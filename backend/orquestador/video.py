"""Prepara los videos adjuntos para Claude: cuadros parejos en JPG y la transcripción del audio con tiempos.

Todo corre en un único hilo de fondo, de a un video por vez, así el servidor sigue respondiendo y la memoria
no se dispara con dos videos a la vez. Lo que sale queda junto al video, en `<id>.video/`.
"""
import asyncio
import fractions
import gc
import json
import logging
import math
import os
import queue
import shutil
import threading
from pathlib import Path
from typing import Callable, Optional

from .dominio import TraspasoError
from .heap import trim_heap
from .video_carpeta import ESTADO, TRANSCRIPCION, carpeta_de, leer_estado, nombre_cuadro  # noqa: F401

log = logging.getLogger(__name__)

MAX_SEGUNDOS = 600.0
PASO = 2.0
MAX_CUADROS = 30
LADO_MAX = 1280
HILOS_DECODER = 2
DEMUXERS = {"mp4": "mov", "mov": "mov", "webm": "matroska"}
SAMPLE_RATE = 16000
ERR_LEER = "no se pudo leer el video"
ERR_LARGO = "el video supera los 10 minutos"
ERR_CORTADO = "la preparación del video se cortó; volvé a subirlo"
ERR_FALLO = "falló la preparación del video"


def _escribir(destino: Path, datos: bytes) -> None:
    fd = os.open(destino, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(datos)


def _escribir_estado(carpeta: Path, datos: dict) -> None:
    tmp = carpeta / f".{ESTADO}.tmp"
    tmp.unlink(missing_ok=True)
    _escribir(tmp, json.dumps(datos, ensure_ascii=False).encode())
    os.replace(tmp, carpeta / ESTADO)


def instantes(duracion: float) -> list[float]:
    """Uno cada PASO segundos dentro del video; si no entran en MAX_CUADROS, MAX_CUADROS repartidos parejo."""
    # El contenedor suele decir unas décimas de más (el audio termina después): no vale un cuadro del final.
    cuantos = max(1, math.ceil(duracion / PASO - 0.1))
    if cuantos <= MAX_CUADROS:
        return [i * PASO for i in range(cuantos)]
    return [i * duracion / MAX_CUADROS for i in range(MAX_CUADROS)]


def _tamano(w: int, h: int) -> tuple[int, int]:
    """Tamaño de salida antes de rotar: el lado largo a lo sumo LADO_MAX, siempre par."""
    escala = min(1.0, LADO_MAX / max(w, h))
    par = lambda v: max(2, int(round(v * escala / 2)) * 2)
    return par(w), par(h)


def _jpg(frame, destino: Path) -> None:
    import av
    import numpy as np

    rot = int(getattr(frame, "rotation", 0) or 0) % 360
    w, h = _tamano(frame.width, frame.height)
    img = frame.reformat(width=w, height=h, format="rgb24")
    if rot:
        # La rotación del celu viene como metadato (grados antihorario): se aplica para verlo derecho.
        arr = np.rot90(img.to_ndarray(), k=rot // 90)
        img = av.VideoFrame.from_ndarray(np.ascontiguousarray(arr), format="rgb24")
    out = img.reformat(format="yuvj420p")
    ctx = av.CodecContext.create("mjpeg", "w")
    ctx.width, ctx.height, ctx.pix_fmt = out.width, out.height, "yuvj420p"
    ctx.time_base = fractions.Fraction(1, 25)
    ctx.options = {"qmin": "3", "qmax": "5"}
    datos = b"".join(bytes(p) for p in ctx.encode(out) + ctx.encode(None))
    _escribir(destino, datos)


def _duracion(container, vs) -> Optional[float]:
    if vs.duration is not None and vs.time_base is not None:
        return float(vs.duration * vs.time_base)
    if container.duration is not None:
        return container.duration / 1_000_000
    return None


def _cuadros(path: Path, familia: str, carpeta: Path, avance: Callable[[float], None]) -> tuple[list[int], bool]:
    import av

    with av.open(str(path), mode="r", format=DEMUXERS.get(familia)) as container:
        if not container.streams.video:
            raise TraspasoError(415, ERR_LEER)
        vs = container.streams.video[0]
        vs.thread_type = "AUTO"
        vs.codec_context.thread_count = HILOS_DECODER
        tiene_audio = bool(container.streams.audio)
        duracion = _duracion(container, vs)
        if duracion is None or duracion <= 0:
            raise TraspasoError(415, ERR_LEER)
        if duracion > MAX_SEGUNDOS + 0.5:
            raise TraspasoError(413, ERR_LARGO)
        objetivos = instantes(duracion)
        inicio = float(vs.start_time * vs.time_base) if vs.start_time else 0.0
        peso = 0.5 if tiene_audio else 1.0
        hechos: list[int] = []
        for i, t in enumerate(objetivos):
            container.seek(int((inicio + t) / vs.time_base), stream=vs, backward=True, any_frame=False)
            elegido = None
            for frame in container.decode(vs):
                if frame.time is None:
                    continue
                if frame.time - inicio > MAX_SEGUNDOS + 0.5:
                    raise TraspasoError(413, ERR_LARGO)
                elegido = frame
                if frame.time - inicio + 1e-3 >= t:
                    break
            if elegido is None:
                continue
            segundo = int(round(t))
            if hechos and segundo <= hechos[-1]:
                segundo = hechos[-1] + 1
            _jpg(elegido, carpeta / nombre_cuadro(segundo))
            hechos.append(segundo)
            avance(round(peso * (i + 1) / len(objetivos), 3))
        if not hechos:
            raise TraspasoError(415, ERR_LEER)
        return hechos, tiene_audio


def _mmss(s: float) -> str:
    s = int(s)
    return f"{s // 60:02d}:{s % 60:02d}"


def _transcribir(path: Path, familia: str, voz, carpeta: Path, avance: Callable[[float], None]) -> Optional[str]:
    """Escribe transcripcion.txt; devuelve el motivo si no se pudo transcribir (los cuadros igual sirven)."""
    from .voz import decode

    try:
        audio = decode(path, max_seconds=MAX_SEGUNDOS + 1, family="webm" if familia == "webm" else "mp4")
        duracion = max(audio.size / SAMPLE_RATE, 0.001)
        lineas = []
        for a, b, t in voz.transcribir_segmentos(audio):
            if t:
                lineas.append(f"[{_mmss(a)} - {_mmss(b)}] {t}\n")
            avance(round(0.5 + 0.5 * min(b / duracion, 1.0), 3))
    except TraspasoError as exc:
        return exc.detail
    finally:
        audio = None
    _escribir(carpeta / TRANSCRIPCION, ("".join(lineas) or "(no se entendió nada en el audio)\n").encode())
    return None


def preparar(path: Path, voz, progreso: Optional[Callable[[float], None]] = None) -> dict:
    avisar = progreso or (lambda f: None)
    familia = path.suffix.lower().lstrip(".")
    carpeta = carpeta_de(path)
    if carpeta.exists():
        shutil.rmtree(carpeta)
    carpeta.mkdir(mode=0o700)
    os.chmod(carpeta, 0o700)
    _escribir_estado(carpeta, {"estado": "preparando"})
    try:
        avisar(0.0)
        cuadros, tiene_audio = _cuadros(path, familia, carpeta, avisar)
        resultado = {"estado": "listo", "cuadros": cuadros, "audio": tiene_audio}
        if tiene_audio:
            motivo = _transcribir(path, familia, voz, carpeta, avisar)
            if motivo:
                resultado["sin_transcripcion"] = motivo
        avisar(1.0)
    except TraspasoError as exc:
        resultado = {"estado": "error", "error": exc.detail}
    except Exception as exc:
        log.warning("video: falló la preparación (%s)", type(exc).__name__)
        resultado = {"estado": "error", "error": ERR_LEER}
    finally:
        gc.collect()
        trim_heap()
    if resultado["estado"] == "error":
        for p in carpeta.glob("cuadro-*.jpg"):
            p.unlink(missing_ok=True)
        (carpeta / TRANSCRIPCION).unlink(missing_ok=True)
    _escribir_estado(carpeta, resultado)
    return resultado


class _Hilo:
    """Un solo hilo de fondo con su cola: los videos se preparan de a uno, en el orden en que llegan."""

    def __init__(self):
        self.cola: queue.Queue = queue.Queue()
        self.hilo: Optional[threading.Thread] = None
        self.lock = threading.Lock()

    def __call__(self, fn: Callable[[], None]) -> None:
        self.cola.put(fn)
        with self.lock:
            if self.hilo is None or not self.hilo.is_alive():
                self.hilo = threading.Thread(target=self._correr, name="video", daemon=True)
                self.hilo.start()

    def _correr(self) -> None:
        while True:
            try:
                fn = self.cola.get(timeout=30)
            except queue.Empty:
                with self.lock:
                    if self.cola.empty():
                        self.hilo = None
                        return
                continue
            try:
                fn()
            except Exception:
                log.exception("video: error inesperado en el hilo de fondo")


class VideoService:
    def __init__(self, uploads_dir: Path, voz, ejecutar: Optional[Callable[[Callable[[], None]], None]] = None):
        self.uploads_dir = uploads_dir
        self.voz = voz
        self.ejecutar = ejecutar or _Hilo()
        self._progreso: dict[str, float] = {}
        self._lock = threading.Lock()

    def encolar(self, path: Path) -> None:
        ident = path.name
        with self._lock:
            self._progreso[ident] = 0.0
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None

        def avance(f: float) -> None:
            with self._lock:
                self._progreso[ident] = f

        def trabajo() -> None:
            try:
                preparar(path, self.voz, avance)
            finally:
                with self._lock:
                    self._progreso.pop(ident, None)
                liberar = getattr(self.voz, "liberar_luego", None)
                if liberar and loop is not None and not loop.is_closed():
                    loop.call_soon_threadsafe(liberar)

        self.ejecutar(trabajo)

    def estado(self, ident: str) -> Optional[dict]:
        from .uploads import upload_path

        path = upload_path(self.uploads_dir, ident)
        if path is None:
            return None
        with self._lock:
            en_curso = self._progreso.get(ident)
        if en_curso is not None:
            return {"estado": "preparando", "progreso": en_curso}
        datos = leer_estado(path)
        if datos is None or datos.get("estado") == "preparando":
            return {"estado": "error", "error": ERR_CORTADO}
        if datos.get("estado") == "listo":
            return {**datos, "progreso": 1.0}
        return {"estado": "error", "error": str(datos.get("error") or ERR_FALLO)}
