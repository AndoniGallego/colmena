from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN
from orquestador.app import create_app
from orquestador.enchufe import FakeTerminales, Mux, crear_terminales
from orquestador.enchufe import guardian as guardian_mod
from orquestador.state import StateStore


class GuardianFalso(FakeTerminales):
    """Como el guardián real: la línea pasa a ser un agente Claude al arrancarlo."""

    async def arrancar_claude(self, sesion_id, nombre, resume=None):
        await super().arrancar_claude(sesion_id, nombre, resume)
        sesiones = tuple(
            replace(s, programa="claude", agente="claude", es_agente=True, nombre_agente=nombre,
                    backend="guardian", estado_fuente="guardian") if s.id == sesion_id else s
            for s in self.tablero_actual.sesiones)
        self.cambiar(sesiones=sesiones)


@pytest.fixture
def guardian_falso(monkeypatch):
    creados: list[FakeTerminales] = []

    def fabrica(ruta, *a, **kw):
        g = GuardianFalso(nombre="guardian", poll=0.01)
        g.proximos_ids = [("g1", "g1:t1", "g1:p1")]
        creados.append(g)
        return g

    monkeypatch.setattr(guardian_mod, "ClienteGuardian", fabrica)
    return creados


def test_las_terminales_son_solo_las_del_guardian(cfg, guardian_falso):
    m = crear_terminales(cfg)
    assert isinstance(m, Mux)
    assert [b.nombre for b in m.backends] == ["guardian"]
    assert m.nuevas_en == "guardian"


def test_app_arranca_y_anda_solo_con_el_guardian(cfg, tmp_path, handoffs, guardian_falso, anti_herdr):
    app = create_app(cfg, b"secret", StateStore(tmp_path), dist=tmp_path / "nodist",
                     handoffs_dir=handoffs, uploads_dir=tmp_path / "uploads")
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        r = c.get("/api/board")
        assert r.status_code == 200
        assert "herdr" not in r.text.lower()
    assert anti_herdr == []
