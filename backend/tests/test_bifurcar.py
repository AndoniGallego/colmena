import hashlib
import json
import os
import stat
from pathlib import Path

import pytest
from orquestador.bifurcar import CorteInexistente, CorteInvalido, escribir_copia, recortar

from test_sesiones_viejas import SID, SID2, app_mux, authed_mux, mux_guardian  # noqa: F401

U1, A1, U2, A2, U3 = (f"00000000-0000-4000-8000-00000000000{i}" for i in range(1, 6))
SB, SUM, A3 = ("00000000-0000-4000-8000-0000000000b1", "00000000-0000-4000-8000-0000000000b2",
               "00000000-0000-4000-8000-0000000000b3")
OTRO = "00000000-0000-4000-8000-0000000000ff"


def _filas(sid: str, cwd: str = "/x") -> list[dict]:
    base = {"sessionId": sid, "cwd": cwd}
    return [
        {"type": "mode", "mode": "normal", "sessionId": sid},
        {"type": "user", "uuid": U1, "parentUuid": None, "message": {"content": "primero"}, **base},
        {"type": "api-request", "id": "r1", "sessionId": sid},
        {"type": "assistant", "uuid": A1, "parentUuid": U1,
         "message": {"content": [{"type": "text", "text": "uno"}]}, "session_id": sid, **base},
        {"type": "user", "uuid": U2, "parentUuid": A1, "message": {"content": "segundo"}, **base},
        {"type": "assistant", "uuid": A2, "parentUuid": U2,
         "message": {"content": [{"type": "text", "text": "dos"},
                                 {"type": "tool_use", "id": "t1", "name": "Bash", "input": {}}]}, **base},
        {"type": "permission-mode", "permissionMode": "auto", "sessionId": sid},
        {"type": "ai-title", "aiTitle": "Título", "sessionId": sid},
        {"type": "last-prompt", "lastPrompt": "tercero", "leafUuid": U3, "sessionId": sid},
        {"type": "file-history-snapshot", "messageId": "m"},
        {"type": "user", "uuid": U3, "parentUuid": A2, "message": {"content": "tercero"}, **base},
    ]


def _compactada(sid: str) -> list[dict]:
    filas = _filas(sid)
    filas += [
        {"type": "system", "subtype": "compact_boundary", "uuid": SB, "parentUuid": None,
         "logicalParentUuid": U3, "compactMetadata": {"trigger": "auto"}, "sessionId": sid},
        {"type": "user", "uuid": SUM, "parentUuid": SB, "isCompactSummary": True,
         "message": {"content": "resumen"}, "sessionId": sid},
        {"type": "assistant", "uuid": A3, "parentUuid": SUM,
         "message": {"content": [{"type": "text", "text": "sigo"}]}, "sessionId": sid},
    ]
    return filas


def _lineas(filas: list[dict]) -> list[str]:
    return [json.dumps(f) for f in filas]


def _uuids(salida: list[str]) -> list:
    return [json.loads(x).get("uuid") or json.loads(x)["type"] for x in salida]


def test_recorta_por_cadena_y_conserva_metadatos():
    out = recortar(_lineas(_filas(SID)), A1, "nuevo")
    assert _uuids(out) == ["mode", U1, A1, "permission-mode", "ai-title"]
    for linea in out:
        d = json.loads(linea)
        assert d["sessionId"] == "nuevo"
        assert d.get("session_id", "nuevo") == "nuevo"


def test_corte_en_mensaje_con_herramienta_saca_el_tool_use():
    out = recortar(_lineas(_filas(SID)), A2, "nuevo")
    assert _uuids(out)[-3:] == [A2, "permission-mode", "ai-title"]
    ultimo = json.loads(out[-3])
    assert [b["type"] for b in ultimo["message"]["content"]] == ["text"]


def test_sesion_compactada_sigue_logical_parent():
    out = recortar(_lineas(_compactada(SID)), A3, "nuevo")
    ids = _uuids(out)
    for u in (U1, A1, U2, A2, U3, SB, SUM, A3):
        assert u in ids


def test_uuid_que_no_esta_es_error():
    with pytest.raises(CorteInexistente):
        recortar(_lineas(_filas(SID)), OTRO, "nuevo")


def test_uuid_de_metadato_no_sirve_de_corte():
    filas = _filas(SID) + [{"type": "queue-operation", "uuid": OTRO, "sessionId": SID}]
    with pytest.raises(CorteInexistente):
        recortar(_lineas(filas), OTRO, "nuevo")


def _escribir(path: Path, filas: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(json.dumps(f) for f in filas) + "\nbasura\n", encoding="utf-8")


def _hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_escribir_copia_0600_y_original_intacto(tmp_path):
    orig = tmp_path / "p" / f"{SID}.jsonl"
    _escribir(orig, _filas(SID))
    antes = _hash(orig)
    nuevo = escribir_copia(orig, U2)
    assert _hash(orig) == antes
    copia = orig.parent / f"{nuevo}.jsonl"
    assert stat.S_IMODE(os.stat(copia).st_mode) == 0o600
    assert _uuids(copia.read_text().splitlines()) == ["mode", U1, A1, U2, "permission-mode", "ai-title"]


def test_escribir_copia_no_pisa_un_archivo_existente(tmp_path, monkeypatch):
    orig = tmp_path / "p" / f"{SID}.jsonl"
    _escribir(orig, _filas(SID))
    import orquestador.bifurcar as mod
    monkeypatch.setattr(mod, "_nuevo_sid", lambda: SID2)
    ya = orig.parent / f"{SID2}.jsonl"
    ya.write_text("no tocar\n")
    with pytest.raises(FileExistsError):
        escribir_copia(orig, U2)
    assert ya.read_text() == "no tocar\n"


def _preparar(tmp_path, cfg, projects, sid):
    base = tmp_path / "proj"
    base.mkdir(exist_ok=True)
    cfg.plan_cwds = [str(base)]
    path = projects / "home-cc-proj" / f"{sid}.jsonl"
    _escribir(path, _filas(sid, cwd=str(base)))
    return path


def test_api_abre_en_la_tarjeta_de_la_original(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _, g = mux_guardian
    path = _preparar(tmp_path, cfg, projects, SID)
    antes = _hash(path)
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "bifurca01"})
    assert r.status_code == 200, r.text
    nuevo = r.json()["sesion"]
    assert nuevo != SID
    assert _hash(path) == antes
    copia = path.parent / f"{nuevo}.jsonl"
    assert _uuids(copia.read_text().splitlines()) == ["mode", U1, A1, "permission-mode", "ai-title"]
    calls = g.calls_of("crear_linea")
    assert calls and calls[-1][1] == "g1" and calls[-1][4] == "claude" and calls[-1][5] == nuevo


def test_api_tarjeta_nueva_si_no_esta_en_el_tablero(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _, g = mux_guardian
    _preparar(tmp_path, cfg, projects, SID2)
    r = authed_mux.post(f"/api/sessions/{SID2}/bifurcar", json={"uuid": U2, "id": "bifurca02"})
    assert r.status_code == 200, r.text
    assert g.calls_of("arrancar_claude")[-1][3] == r.json()["sesion"]


def test_api_idempotente_por_id(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _, g = mux_guardian
    path = _preparar(tmp_path, cfg, projects, SID)
    body = {"uuid": A1, "id": "bifurca03"}
    r1 = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json=body)
    r2 = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json=body)
    assert r1.status_code == r2.status_code == 200
    assert r1.json() == r2.json()
    assert len(g.calls_of("crear_linea")) == 1
    assert len(list(path.parent.glob("*.jsonl"))) == 2


def test_api_404_uuid_de_otra_sesion(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _, g = mux_guardian
    path = _preparar(tmp_path, cfg, projects, SID)
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": OTRO, "id": "bifurca04"})
    assert r.status_code == 404
    assert len(list(path.parent.glob("*.jsonl"))) == 1
    assert not g.calls_of("crear_linea")


def test_api_404_sesion_inexistente(authed_mux, tmp_path, cfg, projects):
    _preparar(tmp_path, cfg, projects, SID)
    r = authed_mux.post(f"/api/sessions/{SID2}/bifurcar", json={"uuid": U1, "id": "bifurca05"})
    assert r.status_code == 404


def test_api_422_uuid_invalido(authed_mux, tmp_path, cfg, projects):
    _preparar(tmp_path, cfg, projects, SID)
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": "no-uuid", "id": "bifurca06"})
    assert r.status_code == 422


def test_api_si_falla_la_pestana_borra_la_copia(authed_mux, tmp_path, cfg, projects, mux_guardian):
    from orquestador.enchufe import TerminalesError
    _, g = mux_guardian
    g.falla_arranque = TerminalesError("no")
    path = _preparar(tmp_path, cfg, projects, SID)
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "bifurca07"})
    assert r.status_code == 503
    assert [p.name for p in path.parent.glob("*.jsonl")] == [path.name]


def _u(n: int) -> str:
    return f"00000000-0000-4000-8000-0000000001{n:02d}"


def _paralelo(sid: str = SID) -> list[dict]:
    """Un mensaje de Claude con dos herramientas en paralelo: la cadena simple pierde una rama."""
    s = {"sessionId": sid}

    def a(n, p, bloque):
        return {"type": "assistant", "uuid": _u(n), "parentUuid": p,
                "message": {"id": "msg_1", "content": [bloque]}, **s}
    return [
        {"type": "user", "uuid": _u(1), "parentUuid": None, "message": {"content": "leé dos"}, **s},
        a(2, _u(1), {"type": "text", "text": "leo"}),
        a(3, _u(2), {"type": "tool_use", "id": "t1", "name": "Read", "input": {}}),
        a(4, _u(2), {"type": "tool_use", "id": "t2", "name": "Read", "input": {}}),
        {"type": "user", "uuid": _u(5), "parentUuid": _u(3),
         "message": {"content": [{"type": "tool_result", "tool_use_id": "t1", "content": "uno"}]}, **s},
        {"type": "user", "uuid": _u(6), "parentUuid": _u(4),
         "message": {"content": [{"type": "tool_result", "tool_use_id": "t2", "content": "dos"}]}, **s},
        {"type": "assistant", "uuid": _u(7), "parentUuid": _u(6),
         "message": {"id": "msg_2", "content": [{"type": "text", "text": "listo"}]}, **s},
        {"type": "user", "uuid": _u(8), "parentUuid": _u(7), "message": {"content": "después"}, **s},
    ]


def _bloques(out: list[str], tipo: str, clave: str) -> set:
    ids = set()
    for linea in out:
        content = (json.loads(linea).get("message") or {}).get("content")
        if isinstance(content, list):
            ids |= {b[clave] for b in content if isinstance(b, dict) and b.get("type") == tipo}
    return ids


def test_herramientas_en_paralelo_no_quedan_sin_resultado():
    out = recortar(_lineas(_paralelo()), _u(7), "nuevo")
    assert _bloques(out, "tool_use", "id") == {"t1", "t2"}
    assert _bloques(out, "tool_result", "tool_use_id") == {"t1", "t2"}
    assert _uuids(out) == [_u(n) for n in range(1, 8)]


def test_corte_en_mensaje_solo_de_herramientas_es_invalido():
    with pytest.raises(CorteInvalido):
        recortar(_lineas(_paralelo()), _u(4), "nuevo")


def test_herramienta_sin_resultado_antes_del_corte_es_invalido():
    s = {"sessionId": SID}
    filas = [
        {"type": "user", "uuid": _u(1), "parentUuid": None, "message": {"content": "x"}, **s},
        {"type": "assistant", "uuid": _u(2), "parentUuid": _u(1),
         "message": {"id": "m", "content": [{"type": "tool_use", "id": "t9", "name": "Bash", "input": {}}]}, **s},
        {"type": "assistant", "uuid": _u(3), "parentUuid": _u(2),
         "message": {"id": "m", "content": [{"type": "text", "text": "y"}]}, **s},
        {"type": "user", "uuid": _u(4), "parentUuid": _u(3),
         "message": {"content": [{"type": "tool_result", "tool_use_id": "t9", "content": "r"}]}, **s},
    ]
    with pytest.raises(CorteInvalido):
        recortar(_lineas(filas), _u(3), "nuevo")


def test_no_parsea_las_lineas_de_ruido(tmp_path, monkeypatch):
    import orquestador.bifurcar as mod
    orig = tmp_path / "p" / f"{SID}.jsonl"
    ruido = {"type": "api-request-blob", "sessionId": SID, "message": "x" * 1000}
    _escribir(orig, [ruido] + _filas(SID) + [ruido])
    vistos: list = []
    real = json.loads

    def espia(raw, *a, **k):
        vistos.append(raw if isinstance(raw, bytes) else raw.encode())
        return real(raw, *a, **k)
    monkeypatch.setattr(mod.json, "loads", espia)
    escribir_copia(orig, A1)
    monkeypatch.setattr(mod.json, "loads", real)
    assert vistos and not any(b"api-request-blob" in v for v in vistos)


def test_api_uuid_inexistente_no_gasta_el_cupo(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _preparar(tmp_path, cfg, projects, SID)
    base = tmp_path / "proj"
    for i in range(5):
        authed_mux.post("/api/terminales/nueva", json={"carpeta": str(base), "tipo": "shell", "id": f"cupo000{i}"})
    for i in range(3):
        r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": OTRO, "id": f"cupomal{i}"})
        assert r.status_code == 404
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "cupobien"})
    assert r.status_code == 200, r.text


def test_api_429_tope(authed_mux, tmp_path, cfg, projects, mux_guardian):
    path = _preparar(tmp_path, cfg, projects, SID)
    base = tmp_path / "proj"
    for i in range(6):
        authed_mux.post("/api/terminales/nueva", json={"carpeta": str(base), "tipo": "shell", "id": f"tope000{i}"})
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "topebif1"})
    assert r.status_code == 429
    assert len(list(path.parent.glob("*.jsonl"))) == 1


def test_api_corte_invalido_422(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _preparar(tmp_path, cfg, projects, SID)
    path = projects / "home-cc-proj" / f"{SID}.jsonl"
    _escribir(path, [{**f, "cwd": str(tmp_path / "proj")} for f in _paralelo(SID)])
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": _u(4), "id": "invalid1"})
    assert r.status_code == 422


def test_api_mismo_id_con_otro_mensaje_es_409(authed_mux, tmp_path, cfg, projects, mux_guardian):
    _preparar(tmp_path, cfg, projects, SID)
    assert authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "mismoid1"}).status_code == 200
    r = authed_mux.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": U2, "id": "mismoid1"})
    assert r.status_code == 409


def test_api_si_no_arranca_cierra_la_tarjeta_vacia(authed_mux, tmp_path, cfg, projects, mux_guardian):
    from orquestador.enchufe import TerminalesError
    _, g = mux_guardian
    path = _preparar(tmp_path, cfg, projects, SID2)
    g.falla_arranque = TerminalesError("no")
    r = authed_mux.post(f"/api/sessions/{SID2}/bifurcar", json={"uuid": U2, "id": "vacia001"})
    assert r.status_code == 503
    espacios = [c[1] for c in g.calls if c[0] == "cerrar"]
    assert espacios, "la tarjeta nueva quedó abierta"
    assert [p.name for p in path.parent.glob("*.jsonl")] == [path.name]


def test_api_cualquier_excepcion_borra_la_copia(app_mux, tmp_path, cfg, projects, monkeypatch):
    from conftest import ORIGIN, PIN
    from fastapi.testclient import TestClient
    path = _preparar(tmp_path, cfg, projects, SID)

    async def explota(*a, **k):
        raise RuntimeError("boom")
    monkeypatch.setattr(app_mux.state.tacciones, "_abrir_claude_resume", explota)
    with TestClient(app_mux, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000),
                    raise_server_exceptions=False) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        r = c.post(f"/api/sessions/{SID}/bifurcar", json={"uuid": A1, "id": "explota1"})
    assert r.status_code == 500
    assert [p.name for p in path.parent.glob("*.jsonl")] == [path.name]
