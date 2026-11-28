"""Despertadores en la app: API de Ando, aprobación de un pedido de otra sesión y Stop del hilo principal."""
import asyncio

from test_pedidos_pestana import SID, apagada_app, enchufe, protegida_app, sender, wall  # noqa: F401

from orquestador import despertadores as dsp

from orquestador.dominio import PREFIJO_PEDIDO


def _crear(c, **kw):
    body = {"pane_id": "w1:p1", "texto": "Retomá el MR", "disparo": {"tipo": "en", "minutos": 30}, **kw}
    return c.post("/api/despertadores", json=body)


def test_ando_crea_lista_y_cancela(apagada_app):
    c, app, _, _, _ = apagada_app
    r = _crear(c)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["estado"] == "pendiente" and d["origen"] == {"tipo": "ando"} and d["destino"]["pane_id"] == "w1:p1"
    assert d["destino"]["nombre"] == "Uno"
    lista = c.get("/api/despertadores").json()["items"]
    assert [x["id"] for x in lista] == [d["id"]] and lista[0]["cuando_texto"]
    assert c.get("/api/despertadores?pane_id=w2:p1").json()["items"] == []
    r = c.delete(f"/api/despertadores/{d['id']}")
    assert r.status_code == 200 and r.json()["estado"] == "cancelado"
    assert c.delete("/api/despertadores/" + "0" * 32).status_code == 404


def test_api_valida(apagada_app):
    c, _, _, _, _ = apagada_app
    assert _crear(c, pane_id="w9:p9").status_code == 404
    assert _crear(c, disparo={"tipo": "en", "minutos": 0}).status_code == 422
    assert _crear(c, texto="").status_code == 422
    assert _crear(c, extra=1).status_code == 422
    assert c.delete("/api/despertadores/no-hex").status_code == 422


def test_aprobar_un_pedido_programado_crea_el_despertador(apagada_app):
    c, app, _, _, _ = apagada_app
    item, _ = app.state.pedidos_sesion.programada("mirá el deploy", None, {"pane_id": "w1:p1", "nombre": "Uno"},
                                                  "w2:p9", "c-otra", "Otra", via="mcp",
                                                  disparo={"tipo": "en", "minutos": 15})
    r = c.post(f"/api/pedidos-pestana/{item['id']}/abrir")
    assert r.status_code == 200, r.text
    [d] = app.state.despertadores.listar()
    assert d["disparo"] == {"tipo": "en", "minutos": 15} and d["origen"]["pane_id"] == "w2:p9"
    assert d["ident"] == item["id"]
    res = app.state.pedidos_pestana.get(item["id"])["resultado"]
    assert res["despertador_id"] == d["id"] and res["en_segundos"] == 900


def test_al_vencer_lo_manda_con_prefijo_por_mensajes(apagada_app, monkeypatch):
    c, app, _, _, _ = apagada_app
    enviados = []

    async def execute(body, auditoria=None):
        enviados.append(body)
        return {"ok": True}

    monkeypatch.setattr(app.state.mensajes, "execute", execute)
    desp = app.state.despertadores
    d = desp.crear(destino={"pane_id": "w1:p1", "nombre": "Uno"}, texto="hola", disparo={"tipo": "en", "minutos": 1},
                   origen={"tipo": "sesion", "pane_id": "w2:p9", "nombre": "Otra"})
    desp._items[-1]["vence"] -= 120
    asyncio.run(desp.tick())
    [body] = enviados
    assert body.pane_id == "w1:p1" and body.origen == "programada" and body.texto == PREFIJO_PEDIDO + "hola"
    assert desp.get(d["id"])["estado"] == "entregado"


def test_no_se_programa_para_el_orquestador(apagada_app, monkeypatch):
    c, app, _, _, _ = apagada_app
    monkeypatch.setattr(app.state.hub, "self_pane_id", "w1:p1")
    r = _crear(c)
    assert r.status_code == 422 and "orquestador" in r.json()["detail"]
    assert app.state.despertadores.listar() == []


def test_no_se_programa_para_el_workspace_protegido(protegida_app):
    c, app, _, _, _ = protegida_app
    r = _crear(c, pane_id="w2:p9")
    assert r.status_code == 422 and "protegid" in r.json()["detail"]
    assert _crear(c).status_code == 200


def test_tablero_sin_snapshot_es_sin_tablero(apagada_app, monkeypatch):
    c, app, _, _, _ = apagada_app
    desp = app.state.despertadores
    assert desp.estado_de("w1:p1") not in (None, dsp.SIN_TABLERO)
    assert desp.estado_de("w9:p9") is None
    monkeypatch.setattr(app.state.hub, "board", None)
    assert desp.estado_de("w1:p1") == dsp.SIN_TABLERO
    assert desp.estado_de("w9:p9") == dsp.SIN_TABLERO
