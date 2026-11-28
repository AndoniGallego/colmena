"""Frenar desde Colmena cierra el turno en el estado de la sesión (Claude Code no manda Stop tras un Esc)."""

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, make_snapshot
from orquestador.app import create_app
from orquestador.board import BoardHub
from orquestador.digest import DigestService
from orquestador.enchufe import FakeTerminales, NoTomado
from orquestador.ganchos.mensaje import Ids, MensajeGancho
from orquestador.state import StateStore

PANE = "w1:p1"


@pytest.fixture
def enchufe():
    return FakeTerminales.desde_snapshot(make_snapshot("working"), poll=0.01)


@pytest.fixture
def hub(cfg, enchufe):
    h = BoardHub(enchufe, DigestService(cfg.projects_dir()))
    h.self_pane_id = "w2:p9"
    return h


@pytest.fixture
def authed(cfg, tmp_path, handoffs, enchufe, hub):
    app = create_app(cfg, b"secret", StateStore(tmp_path), hub=hub, digests=hub.digests,
                     dist=tmp_path / "nodist", handoffs_dir=handoffs, uploads_dir=tmp_path / "uploads", enchufe=enchufe)
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        yield c


def _trabajando(hub):
    hub.estados.recibir(MensajeGancho("UserPromptSubmit", "global", Ids(None, PANE, "w1:t1", "w1", "s1"), {}), PANE)
    assert hub.estados.estado_de(PANE).estado == "working"


def test_frenar_deja_la_sesion_esperando(authed, hub):
    _trabajando(hub)
    assert authed.post("/api/sessions/stop", json={"pane_id": PANE}).status_code == 200
    assert hub.estados.estado_de(PANE).estado == "idle"


def test_frenar_que_falla_no_toca_el_estado(authed, hub, enchufe):
    _trabajando(hub)
    enchufe.fallas["interrumpir"] = NoTomado("boom")
    assert authed.post("/api/sessions/stop", json={"pane_id": PANE}).status_code == 502
    assert hub.estados.estado_de(PANE).estado == "working"
