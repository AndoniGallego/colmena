"""GET/PUT /api/ias: sesión + CSRF y errores en castellano."""
from conftest import ORIGIN
from fastapi.testclient import TestClient
from test_pedidos_pestana import apagada_app, armar_app, enchufe, sender, wall  # noqa: F401


def test_get_devuelve_trabajos_e_ias(apagada_app):
    c = apagada_app[0]
    r = c.get("/api/ias")
    assert r.status_code == 200
    d = r.json()
    assert set(d["trabajos"]) == {"obrera", "revisor", "reunion", "mrs", "memorias"}
    assert {i["id"] for i in d["ias"]} == {"claude", "cursor", "codex", "gemini"}


def test_put_invalido_da_400_en_castellano(apagada_app):
    c = apagada_app[0]
    r = c.put("/api/ias", json={"trabajos": {"reunion": {"ia": "cursor"}}})
    assert r.status_code == 400 and "no sirve" in r.json()["detail"]
    assert c.put("/api/ias", json={"trabajos": {"nada": {"ia": "claude"}}}).status_code == 400
    assert c.put("/api/ias", json={"trabajos": "x"}).status_code == 400


def test_put_sin_csrf_403(apagada_app):
    c = apagada_app[0]
    r = c.put("/api/ias", json={"trabajos": {}}, headers={"Origin": "http://otro"})
    assert r.status_code == 403


def test_put_valido_guarda(apagada_app):
    c, app = apagada_app[0], apagada_app[1]
    app.state.ias._buscar = lambda ia: f"/b/{ia}"
    r = c.put("/api/ias", json={"trabajos": {"revisor": {"ia": "claude", "modelo": "opus"}}})
    assert r.status_code == 200 and r.json()["trabajos"]["revisor"] == {"ia": "claude", "modelo": "opus"}
    assert app.state.ias.de("revisor") == ("claude", "opus")


def test_put_contexto_guarda_y_valida(apagada_app):
    c, app = apagada_app[0], apagada_app[1]
    r = c.put("/api/ias", json={"contexto": {"claude": {"avisa": 40, "compacta": 60}}})
    assert r.status_code == 200 and r.json()["contexto"]["claude"] == {"avisa": 40, "compacta": 60}
    assert app.state.ias.contexto("claude") == {"avisa": 40, "compacta": 60}
    r = c.put("/api/ias", json={"contexto": {"claude": {"avisa": 70}}})
    assert r.status_code == 400 and "menor" in r.json()["detail"]
    assert c.put("/api/ias", json={}).status_code == 400
