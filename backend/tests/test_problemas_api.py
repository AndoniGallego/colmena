"""Lista de problemas reportados por sesiones: API de Ando, push y evento."""
import asyncio

from test_pedidos_pestana import SID, apagada_app, enchufe, sender, wall  # noqa: F401

YO = {"sesion_id": "w1:p1", "pane_id": "w1:p1", "nombre": "Uno", "claude_session_id": "c-uno", "modo": None}


def _reportar(app, **kw):
    args = {"tipo": "credencial", "detalle": "El token da 401", **kw}
    return asyncio.run(app.state.mcp_ops["reportar_problema"](YO, args))


def test_lista_marca_visto_y_borra(apagada_app):
    c, app, _, _, _ = apagada_app
    assert c.get("/api/problemas").json() == {"items": [], "sin_ver": 0}
    _reportar(app)
    _reportar(app, tipo="entorno", detalle="docker caído")
    j = c.get("/api/problemas").json()
    assert j["sin_ver"] == 2 and {i["tipo"] for i in j["items"]} == {"credencial", "entorno"}
    assert all(i["sesion_id"] == "w1:p1" and i["nombre"] == "Uno" for i in j["items"])
    iid = j["items"][0]["id"]
    r = c.post(f"/api/problemas/{iid}/visto")
    assert r.status_code == 200 and r.json()["visto"] is True
    assert c.get("/api/problemas").json()["sin_ver"] == 1
    assert c.post("/api/problemas/vistos").json() == {"marcados": 1}
    assert c.get("/api/problemas").json()["sin_ver"] == 0
    assert c.delete(f"/api/problemas/{iid}").status_code == 200
    assert c.delete(f"/api/problemas/{iid}").status_code == 404
    assert c.post("/api/problemas/limpiar").json() == {"borrados": 1}
    assert c.get("/api/problemas").json()["items"] == []


def test_valida_ids(apagada_app):
    c, _, _, _, _ = apagada_app
    assert c.post("/api/problemas/no-hex/visto").status_code == 422
    assert c.delete("/api/problemas/no-hex").status_code == 422
    assert c.post("/api/problemas/" + "0" * 32 + "/visto").status_code == 404


def test_pide_sesion(apagada_app):
    c, _, _, _, _ = apagada_app
    c.cookies.clear()
    assert c.get("/api/problemas").status_code in (401, 403)


def test_el_reporte_manda_push_y_evento(apagada_app):
    c, app, _, _, _ = apagada_app
    visto = []
    original = app.state.mcp_ops["reportar_problema"].__self__
    original.emit = lambda: visto.append(1)
    _reportar(app)
    assert visto == [1]
    avisos = c.get("/api/avisos").json()
    assert any("Problema en Uno: Credencial" in str(a) for a in avisos.get("items", []))


def test_vistos_y_limpiar_respetan_la_sesion(apagada_app):
    c, app, _, _, _ = apagada_app
    _reportar(app)
    otra = {**YO, "sesion_id": "w2:p1", "pane_id": "w2:p1", "nombre": "Dos"}
    asyncio.run(app.state.mcp_ops["reportar_problema"](otra, {"tipo": "entorno", "detalle": "docker caído"}))
    assert c.post("/api/problemas/vistos", params={"sesion": "w1:p1"}).json() == {"marcados": 1}
    por_sesion = {i["sesion_id"]: i["visto"] for i in c.get("/api/problemas").json()["items"]}
    assert por_sesion == {"w1:p1": True, "w2:p1": False}
    assert c.post("/api/problemas/vistos", params={"sesion": "w2:p1"}).json() == {"marcados": 1}
    assert c.post("/api/problemas/limpiar", params={"sesion": "w1:p1"}).json() == {"borrados": 1}
    assert [i["sesion_id"] for i in c.get("/api/problemas").json()["items"]] == ["w2:p1"]
    assert c.post("/api/problemas/limpiar").json() == {"borrados": 1}


def test_sesion_invalida_es_422(apagada_app):
    c, _, _, _, _ = apagada_app
    assert c.post("/api/problemas/vistos", params={"sesion": "x" * 81}).status_code == 422
