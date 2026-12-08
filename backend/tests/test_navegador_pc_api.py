import asyncio
import base64

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, make_snapshot
from orquestador.app import create_app
from orquestador.board import BoardHub
from orquestador.digest import DigestService
from orquestador.enchufe import FakeTerminales
from orquestador.push import PushService
from orquestador.state import StateStore
from test_avisos import Sender
from test_navegador_pc import png

DEV = "device-abc123"
PANE = "w1:p1"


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


def pedido(c, op="estado", args=None):
    """Deja un pedido en vuelo con una PC falsa conectada; devuelve (future, evento)."""
    store = c.app.state.navegador_pc
    q: asyncio.Queue = asyncio.Queue(maxsize=8)
    store.pc_conectada(DEV, q)
    while not q.empty():
        q.get_nowait()
    fut = c.portal.start_task_soon(store.pedir, PANE, "Tienda", op, args or {})
    nombre, ev = c.portal.call(_esperar, q)
    assert nombre == "navegador"
    return fut, ev


def responder(c, ev, resultado, token=None, device=DEV):
    return c.post("/api/navegador/respuesta",
                  json={"id": ev["id"], "device": device, "token": token or ev["token"], "resultado": resultado})


def test_respuesta_resuelve_el_pedido(pclient):
    fut, ev = pedido(pclient)
    assert ev["op"] == "estado" and ev["sesion"] == "Tienda"
    r = responder(pclient, ev, {"url": "http://localhost:8080/", "titulo": "Tienda", "abierta": True})
    assert r.status_code == 200
    assert fut.result(timeout=5)["url"] == "http://localhost:8080/"


def test_respuesta_token_malo_404(pclient):
    fut, ev = pedido(pclient)
    assert responder(pclient, ev, {"url": "about:blank", "titulo": "", "abierta": True}, token="x").status_code == 404
    assert responder(pclient, ev, {"url": "about:blank", "titulo": "", "abierta": True}, device="device-otro1").status_code == 404
    assert responder(pclient, {"id": "no/valido", "token": "t"}, {}).status_code == 422
    fut.cancel()


def test_respuesta_con_captura_de_3_mb_entra(pclient):
    fut, ev = pedido(pclient, "captura")
    datos = png(100, 100) + b"\x00" * (3 * 1024 * 1024)
    imagen = {"tipo": "png", "ancho": 100, "alto": 100, "b64": base64.b64encode(datos).decode()}
    r = responder(pclient, ev, {"url": "https://x/", "titulo": "X", "imagen": imagen})
    assert r.status_code == 200
    assert fut.result(timeout=5)["ruta"].endswith(".png")


def test_frenar_solo_desde_la_pc_conectada(pclient):
    store = pclient.app.state.navegador_pc
    store.pc_conectada(DEV, asyncio.Queue())
    assert pclient.post("/api/navegador/frenar", json={"device": "device-otro1"}).status_code == 403
    assert pclient.post("/api/navegador/frenar", json={"device": DEV}).status_code == 200


def test_sin_sesion_401(client):
    assert client.post("/api/navegador/frenar", json={"device": DEV}).status_code == 401
    assert client.post("/api/navegador/respuesta",
                       json={"id": "a", "device": DEV, "token": "t", "resultado": {}}).status_code == 401


def test_evento_navegador_llega_a_la_pc_por_sse(app, authed):
    cookie = "; ".join(f"{k}={v}" for k, v in authed.cookies.items())
    visto = {}

    async def correr():
        headers = [(b"host", b"testserver"), (b"origin", b"http://testserver"), (b"cookie", cookie.encode())]
        scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET",
                 "scheme": "https", "path": "/api/events", "raw_path": b"/api/events",
                 "query_string": f"cid={DEV}&pc=1".encode(), "headers": headers,
                 "client": ("127.0.0.1", 5000), "server": ("testserver", 443)}
        cuerpo, primero, desconectar = [], asyncio.Event(), asyncio.Event()

        async def receive():
            await desconectar.wait()
            return {"type": "http.disconnect"}

        async def send(msg):
            if msg["type"] == "http.response.body" and msg.get("body"):
                cuerpo.append(msg["body"])
                primero.set()

        t = asyncio.create_task(app(scope, receive, send))
        await asyncio.wait_for(primero.wait(), 5)
        store = app.state.navegador_pc
        visto["dentro"] = store.pc_objetivo()
        pedir = asyncio.create_task(store.pedir(PANE, "Tienda", "estado", {}))
        for _ in range(100):
            if b"event: navegador" in b"".join(cuerpo):
                break
            await asyncio.sleep(0.01)
        visto["evento"] = b"event: navegador" in b"".join(cuerpo)
        pedir.cancel()
        desconectar.set()
        t.cancel()
        for tarea in (t, pedir):
            try:
                await tarea
            except BaseException:
                pass
        visto["fuera"] = store.pc_objetivo()

    authed.portal.call(correr)
    assert visto == {"dentro": DEV, "evento": True, "fuera": None}


@pytest.mark.unix
def test_el_socket_del_cli_se_abre_al_arrancar(cfg, tmp_path, handoffs):
    ruta = tmp_path / "colmena" / "navegador.sock"
    ruta.parent.mkdir()
    app = create_app(cfg, b"secret", StateStore(tmp_path), dist=tmp_path / "nodist", handoffs_dir=handoffs,
                     navegador_socket=ruta)
    with TestClient(app, base_url="https://testserver", headers=ORIGIN):
        assert ruta.exists()
