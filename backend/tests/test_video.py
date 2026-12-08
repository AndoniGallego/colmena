"""Videos adjuntos: se validan por firma, Colmena les saca cuadros y transcripción y recién ahí se mandan."""
import fractions
import json
import os
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN
from orquestador import uploads, video
from orquestador.app import create_app
from orquestador.dominio import TraspasoError
from orquestador.state import StateStore


def make_video(path, seconds=6.0, fps=5, size=(64, 48), codec="mpeg4", audio=True, fmt=None):
    """Video sintético chiquito: cada cuadro tiene un gris distinto y, si pide audio, un tono."""
    import av

    w, h = size
    with av.open(str(path), "w", format=fmt) as out:
        vs = out.add_stream(codec, rate=fps)
        vs.width, vs.height, vs.pix_fmt = w, h, "yuv420p"
        aus = None
        if audio:
            aus = out.add_stream("aac" if path.suffix != ".webm" else "libopus", rate=48000)
            aus.layout = "mono"
        for i in range(int(seconds * fps)):
            img = np.full((h, w, 3), (i * 7) % 255, np.uint8)
            frame = av.VideoFrame.from_ndarray(img, format="rgb24")
            frame.pts = i
            frame.time_base = fractions.Fraction(1, fps)
            for pkt in vs.encode(frame):
                out.mux(pkt)
        for pkt in vs.encode():
            out.mux(pkt)
        if aus is not None:
            rate, n = 48000, int(seconds * 48000)
            t = np.arange(n) / rate
            pcm = (0.2 * np.sin(2 * np.pi * 440 * t)).astype(np.float32).reshape(1, -1)
            step = 960
            for k in range(0, n, step):
                af = av.AudioFrame.from_ndarray(np.ascontiguousarray(pcm[:, k:k + step]), format="flt", layout="mono")
                af.sample_rate = rate
                af.pts = k
                for pkt in aus.encode(af):
                    out.mux(pkt)
            for pkt in aus.encode():
                out.mux(pkt)
    return path


class Seg:
    def __init__(self, start, end, text):
        self.start, self.end, self.text = start, end, text


class FakeVoz:
    def __init__(self, segs=None, motivo=None):
        self.segs = segs if segs is not None else [Seg(0.0, 2.5, " hola "), Seg(2.5, 5.0, "che, mirá esto")]
        self.motivo = motivo
        self.audios = []

    def transcribir_segmentos(self, audio, cancel=None):
        if self.motivo:
            raise TraspasoError(503, self.motivo)
        self.audios.append(audio.size)
        return [(s.start, s.end, s.text.strip()) for s in self.segs]


def inline(fn):
    fn()


@pytest.fixture
def up(tmp_path):
    d = tmp_path / "uploads"
    d.mkdir()
    return d


# --- validación ---------------------------------------------------------------------------------------------

@pytest.mark.parametrize("name,head,ok", [
    ("a.mp4", b"\x00\x00\x00\x20ftypisom", True),
    ("a.mov", b"\x00\x00\x00\x14ftypqt  ", True),
    ("a.mov", b"\x00\x00\x00\x08wide....", True),
    ("a.webm", b"\x1a\x45\xdf\xa3\x01\x00", True),
    ("a.mp4", b"\x00\x00\x00\x18ftypheic", False),
    ("a.mp4", b"\x89PNG\r\n\x1a\n0000", False),
    ("a.webm", b"\x00\x00\x00\x20ftypisom", False),
    ("a.mov", b"GIF89a.........", False),
])
def test_firma_de_video(tmp_path, name, head, ok):
    p = tmp_path / name
    p.write_bytes(head + b"\x00" * 16)
    assert uploads.kind_of(name.rsplit(".", 1)[1]) == "video"
    assert uploads.content_ok(p, name.rsplit(".", 1)[1]) is ok


def test_tope_por_tipo():
    assert uploads.limite_de("mov") == 200 * 1024 * 1024
    assert uploads.limite_de("png") == 20 * 1024 * 1024
    assert uploads.limite_de("pdf") == 20 * 1024 * 1024


# --- preparación -------------------------------------------------------------------------------------------

def test_prepara_cuadros_cada_2s_y_transcripcion(tmp_path):
    src = make_video(tmp_path / "clip.mp4", seconds=6.0)
    voz = FakeVoz()
    vistos = []
    res = video.preparar(src, voz, progreso=vistos.append)
    carpeta = video.carpeta_de(src)
    nombres = sorted(p.name for p in carpeta.glob("cuadro-*.jpg"))
    assert nombres == ["cuadro-0000s.jpg", "cuadro-0002s.jpg", "cuadro-0004s.jpg"]
    for n in nombres:
        assert (carpeta / n).read_bytes()[:3] == b"\xff\xd8\xff"
    texto = (carpeta / "transcripcion.txt").read_text()
    assert texto == "[00:00 - 00:02] hola\n[00:02 - 00:05] che, mirá esto\n"
    assert voz.audios and voz.audios[0] > 16000 * 5
    estado = json.loads((carpeta / "estado.json").read_text())
    assert estado["estado"] == "listo" and estado["cuadros"] == [0, 2, 4] and estado["audio"] is True
    assert res == estado
    assert vistos[-1] == 1.0 and vistos == sorted(vistos)


def test_video_sin_audio_no_tiene_transcripcion(tmp_path):
    src = make_video(tmp_path / "mudo.mp4", seconds=4.0, audio=False)
    voz = FakeVoz()
    res = video.preparar(src, voz)
    assert res["estado"] == "listo" and res["audio"] is False
    assert not (video.carpeta_de(src) / "transcripcion.txt").exists()
    assert voz.audios == []


def test_hevc_mov_de_iphone(tmp_path):
    src = make_video(tmp_path / "iphone.mov", seconds=4.0, codec="libx265", audio=False)
    res = video.preparar(src, FakeVoz())
    assert res["cuadros"] == [0, 2]


def test_webm(tmp_path):
    src = make_video(tmp_path / "pantalla.webm", seconds=4.0, codec="libvpx", audio=True)
    res = video.preparar(src, FakeVoz())
    assert res["cuadros"] == [0, 2] and res["audio"] is True


def test_video_largo_reparte_30_cuadros(tmp_path, monkeypatch):
    src = make_video(tmp_path / "largo.mp4", seconds=90.0, fps=1, audio=False)
    res = video.preparar(src, FakeVoz())
    assert len(res["cuadros"]) == 30
    assert res["cuadros"][0] == 0 and res["cuadros"][-1] >= 84
    assert len(set(res["cuadros"])) == 30


def test_achica_al_lado_largo_1280(tmp_path):
    import av

    src = make_video(tmp_path / "grande.mp4", seconds=2.0, fps=2, size=(1600, 900), audio=False)
    video.preparar(src, FakeVoz())
    with av.open(str(video.carpeta_de(src) / "cuadro-0000s.jpg")) as img:
        f = next(img.decode(video=0))
        assert (f.width, f.height) == (1280, 720)


def test_supera_10_minutos(tmp_path, monkeypatch):
    monkeypatch.setattr(video, "MAX_SEGUNDOS", 3.0)
    src = make_video(tmp_path / "largo.mp4", seconds=6.0, audio=False)
    res = video.preparar(src, FakeVoz())
    assert res["estado"] == "error" and res["error"] == "el video supera los 10 minutos"
    assert not list(video.carpeta_de(src).glob("cuadro-*.jpg"))


def test_video_roto(tmp_path):
    src = tmp_path / "roto.mp4"
    src.write_bytes(b"\x00\x00\x00\x20ftypisom" + os.urandom(2000))
    res = video.preparar(src, FakeVoz())
    assert res == {"estado": "error", "error": "no se pudo leer el video"} | {k: res[k] for k in res if k not in ("estado", "error")}
    assert res["estado"] == "error"


def test_sin_modelo_de_voz_igual_queda_listo_con_motivo(tmp_path):
    src = make_video(tmp_path / "clip.mp4", seconds=2.0)
    res = video.preparar(src, FakeVoz(motivo="la voz está deshabilitada"))
    assert res["estado"] == "listo" and res["audio"] is True
    assert res["sin_transcripcion"] == "la voz está deshabilitada"


# --- texto para Claude --------------------------------------------------------------------------------------

def test_texto_para_claude_con_y_sin_audio(tmp_path):
    con = make_video(tmp_path / "20261206-101010-clip.mp4", seconds=4.0)
    sin = make_video(tmp_path / "20261206-101011-mudo.mp4", seconds=2.0, audio=False)
    png = tmp_path / "20261206-101012-a.png"
    png.write_bytes(b"\x89PNG\r\n\x1a\n")
    video.preparar(con, FakeVoz())
    video.preparar(sin, FakeVoz())
    texto = uploads.con_adjuntos("mirá", [con, png])
    carpeta = video.carpeta_de(con)
    assert texto == (f"mirá (Adjunto: {con} [video: 2 cuadros en {carpeta}/, el nombre dice el segundo, "
                     f"cuadro-0002s.jpg es el segundo 2; transcripción con marcas de tiempo en "
                     f"{carpeta}/transcripcion.txt]) (Adjunto: {png})")
    solo = uploads.con_adjuntos("", [sin])
    assert solo.startswith(f"Te paso {sin} [video: 1 cuadro en ")
    assert solo.endswith("; el video no tiene audio]")


def test_adjunto_video_sin_preparar_no_sale(tmp_path, up):
    src = make_video(up / "20261206-101010-clip.mp4", seconds=2.0)
    with pytest.raises(TraspasoError) as exc:
        uploads.resolve_adjuntos(up, [src.name])
    assert exc.value.status == 409 and exc.value.detail == "el video todavía se está preparando"
    video.carpeta_de(src).mkdir()
    (video.carpeta_de(src) / "estado.json").write_text(json.dumps({"estado": "error", "error": "x"}))
    with pytest.raises(TraspasoError) as exc:
        uploads.resolve_adjuntos(up, [src.name])
    assert exc.value.detail == "el video no se pudo preparar"
    video.preparar(src, FakeVoz())
    assert uploads.resolve_adjuntos(up, [src.name]) == [src.resolve()]


def test_limpieza_borra_carpetas_viejas(up):
    vieja = up / "20240101-000000-a.mp4.video"
    vieja.mkdir()
    (vieja / "cuadro-0000s.jpg").write_bytes(b"x")
    nueva = up / "20261206-000000-b.mp4.video"
    nueva.mkdir()
    pasado = time.time() - 40 * 86400
    os.utime(vieja, (pasado, pasado))
    uploads.cleanup(up)
    assert not vieja.exists() and nueva.exists()


# --- servicio y API ------------------------------------------------------------------------------------------

def test_servicio_estado_progreso_y_corte(up):
    svc = video.VideoService(up, FakeVoz(), ejecutar=lambda fn: None)
    src = make_video(up / "20261206-101010-clip.mp4", seconds=2.0)
    svc.encolar(src)
    assert svc.estado(src.name) == {"estado": "preparando", "progreso": 0.0}
    # Tras un reinicio, lo que había quedado a medias se informa como error.
    otro = video.VideoService(up, FakeVoz(), ejecutar=inline)
    (video.carpeta_de(src)).mkdir(exist_ok=True)
    (video.carpeta_de(src) / "estado.json").write_text(json.dumps({"estado": "preparando"}))
    assert otro.estado(src.name) == {"estado": "error", "error": "la preparación del video se cortó; volvé a subirlo"}
    assert otro.estado("20261206-000000-no-existe.mp4") is None


@pytest.fixture
def vclient(cfg, tmp_path, handoffs, enchufe):
    up = tmp_path / "uploads"
    svc = video.VideoService(up, FakeVoz(), ejecutar=inline)
    app = create_app(cfg, b"secret", StateStore(tmp_path), dist=tmp_path / "nodist", handoffs_dir=handoffs,
                     uploads_dir=up, enchufe=enchufe, video=svc)
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        yield c


def test_api_sube_prepara_y_sirve_miniatura(vclient, tmp_path):
    data = make_video(tmp_path / "clip.mov", seconds=4.0).read_bytes()
    r = vclient.post("/api/uploads", files={"file": ("Mi clip.MOV", data, "video/quicktime")})
    assert r.status_code == 200
    body = r.json()
    assert body["kind"] == "video" and body["id"].endswith("-mi-clip.mov")
    est = vclient.get(f"/api/uploads/{body['id']}/video").json()
    assert est["estado"] == "listo" and est["cuadros"] == [0, 2] and est["progreso"] == 1.0
    poster = vclient.get(f"/api/uploads/{body['id']}/poster")
    assert poster.status_code == 200 and poster.headers["content-type"] == "image/jpeg"
    assert poster.content[:3] == b"\xff\xd8\xff"
    got = vclient.get(f"/api/uploads/{body['id']}", headers={"Range": "bytes=0-9"})
    assert got.status_code == 206 and got.headers["content-type"] == "video/quicktime"


def test_api_estado_de_algo_que_no_es_video(vclient):
    assert vclient.get("/api/uploads/20261206-101010-a.png/video").status_code == 404
    assert vclient.get("/api/uploads/20261206-101010-a.mp4/poster").status_code == 404
    assert vclient.get("/api/uploads/..%2Fx.mp4/video").status_code == 404


def test_api_video_grande_pasa_imagen_grande_no(vclient, monkeypatch, tmp_path):
    monkeypatch.setattr(uploads, "MAX_UPLOAD", 1000)
    data = make_video(tmp_path / "clip.mp4", seconds=2.0).read_bytes()
    assert len(data) > 1000
    assert vclient.post("/api/uploads", files={"file": ("a.mp4", data, "video/mp4")}).status_code == 200
    r = vclient.post("/api/uploads", files={"file": ("a.png", b"\x89PNG\r\n\x1a\n" + b"0" * 2000, "image/png")})
    assert r.status_code == 413 and r.json()["detail"] == "el archivo supera los 20 MB"
    monkeypatch.setattr(uploads, "MAX_VIDEO", 1000)
    r = vclient.post("/api/uploads", files={"file": ("a.mp4", data, "video/mp4")})
    assert r.status_code == 413 and r.json()["detail"] == "el video supera los 200 MB"


def test_api_error_de_preparacion_en_ingles(vclient, tmp_path):
    roto = b"\x00\x00\x00\x20ftypisom" + os.urandom(2000)
    ident = vclient.post("/api/uploads", files={"file": ("a.mp4", roto, "video/mp4")}).json()["id"]
    est = vclient.get(f"/api/uploads/{ident}/video", headers={"X-Colmena-Idioma": "en"}).json()
    assert est["estado"] == "error" and est["error"] == "couldn't read the video"


def test_lo_generado_es_privado(tmp_path):
    import stat

    src = make_video(tmp_path / "clip.mp4", seconds=2.0)
    video.preparar(src, FakeVoz())
    carpeta = video.carpeta_de(src)
    assert stat.S_IMODE(carpeta.stat().st_mode) == 0o700
    for p in carpeta.iterdir():
        assert stat.S_IMODE(p.stat().st_mode) == 0o600, p.name
