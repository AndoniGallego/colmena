"""Aprobar una tarea sin ticket pedida por una sesión: crea la copia con la rama de la tarjeta, en modo default."""
from unittest.mock import AsyncMock

from conftest import SID
from test_pedidos_pestana import _json_cmd, _msg_bash
from test_pedidos_pestana import apagada_app, enchufe, sender, wall  # noqa: F401

CREADO = {"ok": True, "pane_id": "w2:p1", "pane_ids": ["w2:p1"], "ruta": "/tmp/x-aux", "rama": "feature/hacer", "tarea": "t"}


def _pedir(c, app, **kw):
    app.state.pestana_desde_bash(_msg_bash(SID, _json_cmd(accion="tarea", carpeta="/tmp", mensaje="hacé algo", **kw)),
                                 "w1:p1")
    return c.get("/api/pedidos-pestana").json()[0]


def _aprobar(c, app, pid):
    nueva = AsyncMock(return_value=dict(CREADO))
    app.state.tacciones.nueva_tarea = nueva
    app.state.mensajes.execute = AsyncMock(return_value={"ok": True})
    return c.post(f"/api/pedidos-pestana/{pid}/abrir"), nueva


def test_la_tarjeta_trae_la_rama_y_la_base(apagada_app):
    c, app, *_ = apagada_app
    p = _pedir(c, app)
    assert p["accion"] == "tarea" and p["tarea"]["base"] == "defecto" and p["tarea"]["rama"].startswith("feature/")


def test_aprobar_crea_la_copia_en_default_con_la_rama_de_la_tarjeta(apagada_app):
    c, app, *_ = apagada_app
    p = _pedir(c, app, nombre="Aux")
    r, nueva = _aprobar(c, app, p["id"])
    assert r.status_code == 200 and r.json() == {"ok": True, "pane_id": "w2:p1"}
    body = nueva.await_args[0][1]
    assert body.rama == p["tarea"]["rama"] and body.base == "defecto" and body.base_pane is None
    assert body.ticket is None and body.tarea == "hacé algo" and body.nombre == "Aux" and body.repo == "/tmp"
    assert nueva.await_args.kwargs == {"permiso": "default", "nota_ajena": True, "copia_de": None}
    assert app.state.pedidos_pestana.get(p["id"])["estado"] == "abierto"


def test_aprobar_mi_rama_pasa_el_pane_del_pedido(apagada_app):
    c, app, *_ = apagada_app
    app.state.pedidos_sesion.cabeza_de_pane = lambda pane, carpeta: {"head": "a" * 40, "rama": "feature/o",
                                                                       "nombre": "Uno"}
    p = _pedir(c, app, base="mi_rama")
    assert p["tarea"]["rama"].startswith("copia/") and p["tarea"]["origen_rama"] == "feature/o"
    r, nueva = _aprobar(c, app, p["id"])
    assert r.status_code == 200
    body = nueva.await_args[0][1]
    assert body.base == "mi_rama" and body.base_pane == "w1:p1" and body.rama == p["tarea"]["rama"]
    assert nueva.await_args.kwargs["copia_de"] == {"head": "a" * 40, "rama": "feature/o", "session_id": SID}


def test_el_pedido_de_ticket_sigue_igual(apagada_app):
    c, app, *_ = apagada_app
    item, _ = app.state.pedidos_sesion.tarea("SITE-9", "/tmp", "ojo", "w1:p1", SID, "Uno")
    r, nueva = _aprobar(c, app, item["id"])
    body = nueva.await_args[0][1]
    assert r.status_code == 200 and body.ticket == "SITE-9" and body.base is None and body.rama is None
