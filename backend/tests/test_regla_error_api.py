"""API de «Que no se repita»: errores con código y nada escrito hasta aprobar."""
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient

from orquestador.config import Config
from orquestador.regla_error import ReglaError
from orquestador.regla_error_api import build_router


def _cliente(tmp_path):
    async def run(args, stdin, cwd, env, timeout=0):
        obj = {"result": json.dumps({"tipo": "regla", "titulo": "Una", "texto": "Hacé X."}), "usage": {}}
        return 0, json.dumps(obj).encode(), b""
    r = ReglaError(Config(), None, tmp_path / "w", tmp_path / "kit", lambda s: "", runner=run)
    app = FastAPI()
    app.include_router(build_router(r), prefix="/api")
    return TestClient(app)


def test_flujo_proponer_aprobar_y_rechazar(tmp_path):
    c = _cliente(tmp_path)
    p = c.post("/api/regla-error/proponer", json={"origen": "traba", "detalle": "loop de lecturas"}).json()
    assert p["tipo"] == "regla" and not (tmp_path / "kit").exists()
    assert c.post(f"/api/regla-error/{p['id']}/rechazar").json() == {"ok": True}
    assert c.post(f"/api/regla-error/{p['id']}/aprobar", json={"destino": "kit"}).status_code == 404
    p2 = c.post("/api/regla-error/proponer", json={"origen": "problema", "detalle": "x"}).json()
    r = c.post(f"/api/regla-error/{p2['id']}/aprobar", json={"destino": "kit", "texto": "Hacé Y."})
    assert r.status_code == 200 and (tmp_path / "kit" / "reglas" / "trabajo" / "una.md").read_text().endswith("Hacé Y.\n")


def test_valida_entrada(tmp_path):
    c = _cliente(tmp_path)
    assert c.post("/api/regla-error/proponer", json={"origen": "nada", "detalle": "x"}).status_code == 422
    assert c.post("/api/regla-error/proponer", json={"origen": "traba", "detalle": "x" * 401}).status_code == 422
    assert c.post("/api/regla-error/no-hex/aprobar", json={"destino": "kit"}).status_code == 404


def test_la_app_armada_resuelve_el_cwd_de_una_sesion_sin_romper(app):
    # El cwd sale del tablero: un pane que no está devuelve "" (antes, NameError por un nombre fuera de alcance).
    assert app.state.regla_error.cwd_de("w9:p9") == ""
