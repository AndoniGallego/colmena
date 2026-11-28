"""Vigilancia de pipelines en la app: el push de una sesión, la tarjeta Mandar / No y el modo «Mandar solo»."""
import asyncio
from types import SimpleNamespace

from test_pedidos_pestana import apagada_app, enchufe, sender, wall  # noqa: F401

SID = "11111111-1111-4111-8111-111111111111"
OTRA = "22222222-2222-4222-8222-222222222222"


def _info(**kw):
    return {"ref": "7:1", "project_id": 7, "iid": 1, "titulo": "Arreglar login", "repo_corto": "repo7",
            "url": "https://gitlab.com/g/repo7/-/merge_requests/1", "pipeline_id": 501,
            "job": {"id": 901, "nombre": "unit", "etapa": "test", "url": ""}, "mas": 0,
            "log": "AssertionError: 1 != 2", "session_id": SID, "pane_id": "w1:p1", "nombre_sesion": "Uno",
            "auto": False, **kw}


def _mandados(app, monkeypatch):
    llamados = []

    async def mandar_job(pid, iid, job_id, session_id):
        llamados.append((pid, iid, job_id, session_id))
        return {"ok": True}

    monkeypatch.setattr(app.state.mrs, "mandar_job", mandar_job)
    return llamados


def _msg(cmd, sid=SID):
    return SimpleNamespace(datos={"tool_name": "Bash", "tool_input": {"command": cmd}}, ids=SimpleNamespace(claude=sid))


def test_un_push_de_la_sesion_la_pone_en_vigilancia(apagada_app):
    _, app, _, _, _ = apagada_app
    v = app.state.vigilancia
    app.state.vigilar_si_empujo(_msg("git status"))
    assert not v.rapido()
    app.state.vigilar_si_empujo(_msg("git push -u origin feature/x"))
    assert v.rapido() and v.intervalo(150.0) == 60.0
    app.state.vigilar_si_empujo(_msg("git push", sid=None))


def test_la_falla_arma_la_tarjeta_y_aprobarla_manda_el_job(apagada_app, monkeypatch):
    c, app, _, _, _ = apagada_app
    llamados = _mandados(app, monkeypatch)
    asyncio.run(app.state.vigilancia.al_fallo(_info()))
    [fila] = [f for f in app.state.pedidos_pestana.listar_pendientes() if f.get("accion") == "mr_error"]
    assert fila["mr_error"]["job"]["nombre"] == "unit" and fila["via"] == "colmena"
    assert llamados == []
    r = c.post(f"/api/pedidos-pestana/{fila['id']}/abrir")
    assert r.status_code == 200, r.text
    assert llamados == [(7, 1, 901, SID)]
    assert app.state.pedidos_pestana.get(fila["id"])["estado"] == "abierto"
    assert c.post(f"/api/pedidos-pestana/{fila['id']}/abrir").status_code == 409


def test_elegir_otra_sesion_al_aprobar(apagada_app, monkeypatch):
    c, app, _, _, _ = apagada_app
    llamados = _mandados(app, monkeypatch)
    asyncio.run(app.state.vigilancia.al_fallo(_info()))
    [fila] = [f for f in app.state.pedidos_pestana.listar_pendientes() if f.get("accion") == "mr_error"]
    assert c.post(f"/api/pedidos-pestana/{fila['id']}/abrir", json={"session_id": "x;rm"}).status_code == 400
    r = c.post(f"/api/pedidos-pestana/{fila['id']}/abrir", json={"session_id": OTRA})
    assert r.status_code == 200 and llamados == [(7, 1, 901, OTRA)]


def test_mandar_solo_no_arma_tarjeta(apagada_app, monkeypatch):
    _, app, _, _, _ = apagada_app
    llamados = _mandados(app, monkeypatch)
    asyncio.run(app.state.vigilancia.al_fallo(_info(auto=True)))
    assert llamados == [(7, 1, 901, SID)]
    assert not [f for f in app.state.pedidos_pestana.listar_pendientes() if f.get("accion") == "mr_error"]
