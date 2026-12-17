import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN
from orquestador.app import create_app
from orquestador.board import BoardHub
from orquestador.diario_api import build_router
from orquestador.digest import DigestService
from orquestador.push import PushService
from orquestador.state import StateStore
from test_avisos import Sender
from test_diario import servicio

DEV = "device-abc123"


@pytest.fixture
def dclient(tmp_path):
    app = FastAPI()
    app.include_router(build_router(servicio(tmp_path)), prefix="/api")
    with TestClient(app) as c:
        yield c


def test_get_hoy_con_la_forma(dclient):
    r = dclient.get("/api/diario")
    assert r.status_code == 200
    assert {"dia", "generado", "estado", "fuentes", "hoy", "ayer", "hosts"} <= set(r.json())


def test_ya_no_hay_pedido_de_ayer(dclient):
    # El front no lo usa: lo de ayer viene adentro del diario de hoy. El parámetro se ignora.
    r = dclient.get("/api/diario?dia=ayer")
    assert r.status_code == 200 and r.json()["dia"] == dclient.get("/api/diario").json()["dia"]


def test_refrescar(dclient):
    r = dclient.post("/api/diario/refrescar")
    assert r.status_code == 200
    assert r.json()["estado"] == "listo"


def test_refrescar_en_ingles(dclient):
    r = dclient.post("/api/diario/refrescar", headers={"x-colmena-idioma": "en"})
    assert r.status_code == 200


@pytest.fixture
def app_entera(cfg, tmp_path, handoffs, enchufe):
    digests = DigestService(cfg.projects_dir())
    hub = BoardHub(enchufe, digests)
    push = PushService(tmp_path, sender=Sender(), wall=lambda: 1_800_000_000.0)
    app = create_app(cfg, b"secret", StateStore(tmp_path), hub=hub, digests=digests,
                     dist=tmp_path / "nodist", handoffs_dir=handoffs, push=push, enchufe=enchufe)
    llamadas: list = []
    app.state.diario.al_visible = lambda: llamadas.append(1)
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        yield c, push, llamadas, app


def test_diario_pide_sesion(app_entera):
    c, _, _, app = app_entera
    lanzados: list = []
    app.state.diario._lanzar = lanzados.append  # sin armar de verdad: Jira lanzaría `claude`
    assert c.get("/api/diario").status_code == 401
    assert c.post("/api/login", json={"pin": PIN}).status_code == 200
    assert c.get("/api/diario").status_code == 200
    assert lanzados == ["es"]


def test_buen_dia_solo_desde_el_escritorio_con_notch(app_entera):
    c, push, llamadas, app = app_entera
    assert c.post("/api/login", json={"pin": PIN}).status_code == 200
    push.presencia.connect(DEV)
    app.state.navegador_pc.pc_objetivo = lambda: "notch-device-1"
    c.post("/api/presencia", json={"visible": True, "device": DEV})
    assert llamadas == []
    c.post("/api/presencia", json={"visible": False, "device": DEV, "escritorio": True})
    assert llamadas == []
    c.post("/api/presencia", json={"visible": True, "device": DEV, "escritorio": True})
    assert llamadas == [1]


def test_buen_dia_no_sin_notch_conectado(app_entera):
    c, push, llamadas, _ = app_entera
    assert c.post("/api/login", json={"pin": PIN}).status_code == 200
    push.presencia.connect(DEV)
    c.post("/api/presencia", json={"visible": True, "device": DEV, "escritorio": True})
    assert llamadas == []


def test_confirmar_buen_dia(dclient, tmp_path):
    assert dclient.post("/api/diario/buen-dia").json() == {"ok": True}
    assert json.loads((tmp_path / "diario.json").read_text())["abierto"] == "2026-12-15"
