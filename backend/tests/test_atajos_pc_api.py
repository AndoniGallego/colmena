import asyncio

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, make_snapshot
from orquestador.app import create_app
from orquestador.atajos_pc import ACCIONES
from orquestador.board import BoardHub
from orquestador.digest import DigestService
from orquestador.enchufe import FakeTerminales
from orquestador.push import PushService
from orquestador.state import StateStore
from test_avisos import Sender

DEV = "device-abc123"
DEFECTOS = ("Ctrl+Alt+N", "Ctrl+Alt+M", "Ctrl+Alt+C", "Ctrl+Alt+V")


def informe(**cambios):
    return [{"accion": a, "atajo": cambios.get(a, d), "defecto": d, "ocupado": False}
            for a, d in zip(ACCIONES, DEFECTOS)]


@pytest.fixture
def pclient(cfg, tmp_path, handoffs):
    enchufe = FakeTerminales.desde_snapshot(make_snapshot(), poll=0.01)
    digests = DigestService(cfg.projects_dir())
    hub = BoardHub(enchufe, digests)
    push = PushService(tmp_path, sender=Sender(), wall=lambda: 1_800_000_000.0)
    app = create_app(cfg, b"secret", StateStore(tmp_path), hub=hub, digests=digests,
                     dist=tmp_path / "nodist", handoffs_dir=handoffs, push=push, enchufe=enchufe)
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        yield c


async def _esperar(q):
    return await asyncio.wait_for(q.get(), 5)


def conectar_pc(c):
    store = c.app.state.atajos_pc
    q: asyncio.Queue = asyncio.Queue(maxsize=8)
    store.pc_conectada(DEV, q)
    return q


def pedir_cambio(c, accion="notas", atajo="Ctrl+Alt+K"):
    """Deja un POST /cambiar en vuelo con una PC falsa; devuelve (future, evento)."""
    q = conectar_pc(c)
    fut = c.portal.start_task_soon(lambda: asyncio.to_thread(
        c.post, "/api/atajos-pc/cambiar", json={"accion": accion, "atajo": atajo}))
    nombre, ev = c.portal.call(_esperar, q)
    assert nombre == "atajos_pc_pedido"
    return fut, ev


def responder(c, ev, resultado, token=None, device=DEV):
    return c.post("/api/atajos-pc/respuesta",
                  json={"id": ev["id"], "device": device, "token": token or ev["token"], "resultado": resultado})


def test_get_sin_informe(pclient):
    r = pclient.get("/api/atajos-pc")
    assert r.status_code == 200 and r.json() == {"conectada": False, "atajos": None}


def test_cambiar_ida_y_vuelta(pclient):
    fut, ev = pedir_cambio(pclient)
    assert (ev["accion"], ev["atajo"]) == ("notas", "Ctrl+Alt+K")
    r = responder(pclient, ev, {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": informe(notas="Ctrl+Alt+K")})
    assert r.status_code == 200 and r.json() == {"ok": True}
    resp = fut.result(timeout=5)
    assert resp.status_code == 200 and resp.json() == {"codigo": "ok", "activo": "Ctrl+Alt+K"}


def test_cambiar_sin_pc(pclient):
    r = pclient.post("/api/atajos-pc/cambiar", json={"accion": "notas", "atajo": "Ctrl+Alt+K"})
    assert r.status_code == 200 and r.json() == {"codigo": "sin_pc"}


@pytest.mark.parametrize("cuerpo", [
    {"accion": "otra", "atajo": "Ctrl+Alt+K"},
    {"accion": "notas", "atajo": "mod+k"},
    {"accion": "notas", "atajo": "Win+K"},
    {"accion": "notas", "atajo": "Ctrl+Alt+K", "extra": 1},
])
def test_cambiar_cuerpo_invalido(pclient, cuerpo):
    assert pclient.post("/api/atajos-pc/cambiar", json=cuerpo).status_code == 422


def test_respuesta_con_token_ajeno_da_404(pclient):
    fut, ev = pedir_cambio(pclient)
    ok = {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": informe(notas="Ctrl+Alt+K")}
    assert responder(pclient, ev, ok, token="x").status_code == 404
    assert responder(pclient, ev, ok, device="device-otro1").status_code == 404
    assert responder(pclient, ev, ok).status_code == 200  # el pedido seguía esperando la buena
    assert fut.result(timeout=5).json()["codigo"] == "ok"


def test_respuesta_repetida_da_404(pclient):
    fut, ev = pedir_cambio(pclient)
    ok = {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": informe(notas="Ctrl+Alt+K")}
    assert responder(pclient, ev, ok).status_code == 200
    assert responder(pclient, ev, ok).status_code == 404
    fut.result(timeout=5)


def test_informe_de_la_pc(pclient):
    conectar_pc(pclient)
    r = pclient.post("/api/atajos-pc/informe", json={"device": DEV, "atajos": informe(guia="Ctrl+Alt+J")})
    assert r.status_code == 200
    assert pclient.get("/api/atajos-pc").json() == {"conectada": True, "atajos": informe(guia="Ctrl+Alt+J")}


def test_informe_de_otro_device_da_403(pclient):
    conectar_pc(pclient)
    r = pclient.post("/api/atajos-pc/informe", json={"device": "device-otro1", "atajos": informe()})
    assert r.status_code == 403


def test_informe_mal_formado_da_422(pclient):
    conectar_pc(pclient)
    assert pclient.post("/api/atajos-pc/informe", json={"device": DEV, "atajos": informe() + informe()}).status_code == 422
    assert pclient.post("/api/atajos-pc/informe", json={"device": DEV, "atajos": informe(notas="Win+K")}).status_code == 422
    assert pclient.get("/api/atajos-pc").json()["atajos"] is None


def test_sse_pc_registra_y_suelta(pclient):
    cookie = "; ".join(f"{k}={v}" for k, v in pclient.cookies.items())
    visto = {}

    async def correr():
        app = pclient.app
        headers = [(b"host", b"testserver"), (b"origin", b"http://testserver"), (b"cookie", cookie.encode())]
        scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET",
                 "scheme": "https", "path": "/api/events", "raw_path": b"/api/events",
                 "query_string": f"cid={DEV}&pc=1".encode(), "headers": headers,
                 "client": ("127.0.0.1", 5000), "server": ("testserver", 443)}
        primero, desconectar = asyncio.Event(), asyncio.Event()

        async def receive():
            await desconectar.wait()
            return {"type": "http.disconnect"}

        async def send(msg):
            if msg["type"] == "http.response.body" and msg.get("body"):
                primero.set()

        store = app.state.atajos_pc
        visto["antes"] = store.pc_objetivo()
        t = asyncio.create_task(app(scope, receive, send))
        await asyncio.wait_for(primero.wait(), 5)
        visto["dentro"] = store.pc_objetivo()
        desconectar.set()
        t.cancel()
        try:
            await t
        except BaseException:
            pass
        visto["fuera"] = store.pc_objetivo()

    pclient.portal.call(correr)
    assert visto == {"antes": None, "dentro": DEV, "fuera": None}


def _sse_scope(query: str, cookie: str) -> dict:
    headers = [(b"host", b"testserver"), (b"origin", b"http://testserver"), (b"cookie", cookie.encode())]
    return {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET",
            "scheme": "https", "path": "/api/events", "raw_path": b"/api/events",
            "query_string": query.encode(), "headers": headers,
            "client": ("127.0.0.1", 5000), "server": ("testserver", 443)}


def test_la_ventana_de_reunion_no_es_destino_de_atajos_ni_navegador(pclient):
    cookie = "; ".join(f"{k}={v}" for k, v in pclient.cookies.items())
    visto = {}

    async def correr():
        app = pclient.app
        atajos, nav, reunion = app.state.atajos_pc, app.state.navegador_pc, app.state.reunion
        recibido = {"notch": asyncio.Event(), "vista": asyncio.Event()}
        fin = asyncio.Event()

        def abrir(nombre, query):
            async def receive():
                await fin.wait()
                return {"type": "http.disconnect"}

            async def send(msg):
                if msg["type"] == "http.response.body" and msg.get("body"):
                    recibido[nombre].set()

            return asyncio.create_task(app(_sse_scope(query, cookie), receive, send))

        t1 = abrir("notch", f"cid={DEV}&pc=1")
        await asyncio.wait_for(recibido["notch"].wait(), 5)
        t2 = abrir("vista", "cid=device-reunion9&pc=1&vista=reunion")
        await asyncio.wait_for(recibido["vista"].wait(), 5)
        visto["atajos"], visto["nav"] = atajos.pc_objetivo(), nav.pc_objetivo()
        visto["reunion"] = any(d == "device-reunion9" for d, _ in reunion._pcs)
        visto["informa"] = atajos.informar(DEV, informe())
        fin.set()
        for t in (t1, t2):
            t.cancel()
            try:
                await t
            except BaseException:
                pass

    pclient.portal.call(correr)
    assert visto == {"atajos": DEV, "nav": DEV, "reunion": True, "informa": True}
