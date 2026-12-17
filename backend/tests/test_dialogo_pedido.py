import asyncio

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, SID
from orquestador.dialogos import RespuestaBody
from orquestador.dominio import TraspasoError
from permisos_support import FakeConexion, pr
from test_dialogo_answer import PANE, Scripted, body, post


@pytest.fixture
def herd(projects):
    return Scripted(projects)


@pytest.fixture
def app(cfg, tmp_path, herd, handoffs):
    from orquestador.app import create_app
    from orquestador.board import BoardHub
    from orquestador.digest import DigestService
    from orquestador.state import StateStore

    digests = DigestService(cfg.projects_dir())
    hub = BoardHub(herd, digests)
    hub.self_pane_id = "w2:p9"

    async def no_sleep(_):
        return None

    return create_app(
        cfg,
        b"secret",
        StateStore(tmp_path),
        hub=hub,
        digests=digests,
        dist=tmp_path / "nodist",
        handoffs_dir=handoffs,
        uploads_dir=tmp_path / "uploads",
        dialog_sleep=no_sleep,
        enchufe=herd,
    )


@pytest.fixture
def cliente(app, cfg):
    cfg.permisos = {"desde_app": True}
    with TestClient(
        app,
        base_url="https://testserver",
        headers=ORIGIN,
        client=("127.0.0.1", 5000),
    ) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        yield c


@pytest.fixture
def pedido(cliente, app, cfg):
    def _pedido(msg=None):
        cfg.permisos = {"desde_app": True}
        app.state.permisos.realpath = lambda p: p
        cliente.get("/api/board")
        m = msg or pr()
        c = FakeConexion()
        p = cliente.portal.call(app.state.permisos.atender, m, PANE, c)
        return p, c

    return _pedido


def test_pedido_abierto_no_ofrece_tarjeta_ni_teclas(cliente, herd, pedido):
    herd.set_dialog("bash-1-dialog", "bash-1-dialog", 14)
    hu = cliente.get(f"/api/sessions/{SID}/dialog").json()["huella"]
    pedido(pr())
    r = cliente.get(f"/api/sessions/{SID}/dialog")
    assert r.json()["tipo"] == "pedido"
    res = post(cliente, hu)
    assert res.status_code == 409 and herd.calls_of("teclas") == []


def test_pedido_resuelto_vuelve_al_camino_de_hoy(cliente, herd, pedido, app):
    herd.set_dialog("bash-1-dialog", "bash-1-dialog", 14)
    p, _ = pedido(pr())
    cliente.portal.call(app.state.permisos.resolver_en_terminal, p, "vencido")
    assert cliente.get(f"/api/sessions/{SID}/dialog").json()["tipo"] == "permiso"


def test_pedido_de_otra_sesion_no_inhibe(cliente, herd, pedido):
    herd.set_dialog("bash-1-dialog", "bash-1-dialog", 14)
    pedido(pr(sid="otra-sesion-0000"))
    assert cliente.get(f"/api/sessions/{SID}/dialog").json()["tipo"] == "permiso"


def test_lock_compartido_sin_deadlock(app, cliente, herd, pedido):
    """Mientras decidir responde (bloqueado en Event), answer espera el mismo lock; al soltar, termina sin deadlock."""
    herd.set_dialog("bash-1-dialog", "bash-1-dialog", 14)
    payload = body(cliente, cliente.get(f"/api/sessions/{SID}/dialog").json()["huella"])

    async def esc():
        soltar = asyncio.Event()
        c = FakeConexion(bloquear=soltar)
        p = await app.state.permisos.atender(pr(), PANE, c)
        t_dec = asyncio.create_task(app.state.permisos.decidir(p.id, "permitir"))
        await asyncio.sleep(0)
        assert app.state.locks.get(PANE).locked()
        t_ans = asyncio.create_task(
            app.state.dialogos.answer(RespuestaBody(**payload), "?")
        )
        await asyncio.sleep(0)
        assert not t_ans.done()
        soltar.set()
        await asyncio.wait_for(t_dec, 1)
        try:
            await asyncio.wait_for(t_ans, 1)
        except TraspasoError:
            pass
        async with asyncio.timeout(1):
            async with app.state.locks.structure:
                pass

    cliente.portal.call(esc)


def test_pedido_vencido_del_piso_se_sigue_contestando_desde_la_app(cliente, herd, pedido, app):
    """A los 120 s el pedido vence pero la terminal sigue con el diálogo del gancho: la app lo contesta por teclas."""
    herd.set_dialog("v351-bash-hook-dialog", "v351-bash-hook-dialog", 21)
    app.state.permisos.espera = lambda: 0.3
    p, _ = pedido(pr())
    assert cliente.get(f"/api/sessions/{SID}/dialog").json()["tipo"] == "pedido"

    async def vencer():
        await asyncio.gather(*list(app.state.permisos._vigilancias))

    cliente.portal.call(vencer)
    assert p.estado == "vencido"
    vista = cliente.get(f"/api/sessions/{SID}/dialog").json()
    assert vista["tipo"] == "permiso" and vista["permiso"]["opciones"] == ["si", "no"]
    herd.script = [{"status": "working", "seq": 22, "resolve": True}]
    res = post(cliente, vista["huella"])
    assert res.status_code == 200, res.text
    assert [tuple(c[2]) for c in herd.calls_of("teclas")] == [("1",)]


def test_aprobar_justo_cuando_vence_no_traba_la_tarjeta(cliente, herd, pedido, app):
    """Si Ando aprueba el pedido cuando ya venció, el servidor dice 409 y el diálogo del gancho se contesta desde la app."""
    herd.set_dialog("v351-bash-hook-dialog", "v351-bash-hook-dialog", 21)
    p, _ = pedido(pr())
    cliente.portal.call(app.state.permisos._finalizar_pedido_resuelto, p, "vencido", "vencido")
    r = cliente.post(f"/api/permisos/{p.id}/decidir", json={"accion": "permitir"})
    assert r.status_code == 409
    vista = cliente.get(f"/api/sessions/{SID}/dialog").json()
    assert vista["tipo"] == "permiso" and vista["permiso"]["aviso"].startswith("Colmena siempre te pregunta esto")


def test_pedido_vencido_con_el_dialogo_recortado_se_contesta_desde_la_app(cliente, herd, pedido, app):
    """Comando largo: la terminal recorta el diálogo del gancho (`↑ N more lines`) y la app lo sigue contestando."""
    herd.set_dialog("v351-bash-hook-recortado", "v351-bash-hook-recortado", 31)
    app.state.permisos.espera = lambda: 0.3
    p, _ = pedido(pr(tool_use_id="toolu_01Fixture35101recortado"))
    pre(cliente, app, "toolu_01Fixture35101recortado")

    async def vencer():
        await asyncio.gather(*list(app.state.permisos._vigilancias))

    cliente.portal.call(vencer)
    assert p.estado == "vencido"
    vista = cliente.get(f"/api/sessions/{SID}/dialog").json()
    assert vista["tipo"] == "permiso" and vista["permiso"]["opciones"] == ["si", "no"], vista
    herd.script = [{"status": "working", "seq": 32, "resolve": True}]
    res = post(cliente, vista["huella"])
    assert res.status_code == 200, res.text
    assert [tuple(c[2]) for c in herd.calls_of("teclas")] == [("1",)]


def test_dialogo_recortado_sin_pedido_del_piso_que_lo_respalde_no_se_contesta(cliente, herd, pedido, app):
    """El pedido vencido es de otro tool_use: lo oculto no se puede atar al comando del transcript."""
    herd.set_dialog("v351-bash-hook-recortado", "v351-bash-hook-recortado", 31)
    app.state.permisos.espera = lambda: 0.3
    p, _ = pedido(pr(tool_use_id="toolu_otro"))
    pre(cliente, app, "toolu_otro")

    async def vencer():
        await asyncio.gather(*list(app.state.permisos._vigilancias))

    cliente.portal.call(vencer)
    assert p.estado == "vencido"
    assert cliente.get(f"/api/sessions/{SID}/dialog").json()["tipo"] == "desconocido"


def pre(cliente, app, tool_use_id):
    """El PreToolUse que el piso ve antes de pedir confirmación (sin él, recién arrancado, no hay ancla)."""
    from orquestador.ganchos.mensaje import Ids, MensajeGancho
    msg = MensajeGancho("PreToolUse", "global", Ids(None, PANE, None, None, SID),
                        {"tool_name": "Bash", "tool_use_id": tool_use_id, "tool_input": {"command": "x"}})
    cliente.portal.call(app.state.permisos.senal, SID, "PreToolUse", tool_use_id, msg)
