import pytest
from pydantic import ValidationError
from orquestador.orden_tablero import DesplegadasBody, normalizar_orden
from orquestador.state import StateStore


class FakeQueue:
    def __init__(self):
        self.items = []

    def put_nowait(self, item):
        self.items.append(item)


def test_state_store_desplegadas_vacio(tmp_path):
    s = StateStore(tmp_path)
    assert s.desplegadas() == []
    s.set_desplegadas(["s-madre"])
    assert s.desplegadas() == ["s-madre"]
    s.set_desplegadas([])
    assert s.desplegadas() == []


def test_get_incluye_desplegadas(authed):
    assert authed.get("/api/tablero/orden").json() == {"orden": [], "pestanas": {}, "plegadas": [], "desplegadas": [], "silenciadas": []}


def test_put_y_get(authed):
    r = authed.put("/api/tablero/desplegadas", json={"desplegadas": ["s2", "s-madre"]})
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert authed.get("/api/tablero/orden").json()["desplegadas"] == ["s2", "s-madre"]


@pytest.mark.parametrize(
    "body",
    [
        {"desplegadas": "x"},
        {"desplegadas": [""]},
        {"desplegadas": ["x" * 201]},
        {"desplegadas": ["ok"] * 201},
    ],
)
def test_validacion_422(authed, body):
    assert authed.put("/api/tablero/desplegadas", json=body).status_code == 422


def test_dedup(authed):
    r = authed.put("/api/tablero/desplegadas", json={"desplegadas": ["a", "b", "a", "c", "b"]})
    assert r.status_code == 200
    assert authed.get("/api/tablero/orden").json()["desplegadas"] == ["a", "b", "c"]


def test_requiere_login(client):
    assert client.put("/api/tablero/desplegadas", json={"desplegadas": []}).status_code == 401


def test_emite_sse(authed, app):
    q = FakeQueue()
    app.state.hub.subscribers.add(q)
    r = authed.put("/api/tablero/desplegadas", json={"desplegadas": ["s-madre"]})
    assert r.status_code == 200
    assert ("desplegadas", {"desplegadas": ["s-madre"]}) in q.items


def test_modelo_rechaza_no_lista():
    with pytest.raises(ValidationError):
        DesplegadasBody.model_validate({"desplegadas": 1})


def test_normalizar_desplegadas_dedup():
    assert normalizar_orden(["x", "y", "x"]) == ["x", "y"]
