from __future__ import annotations

import asyncio
import json

import pytest

from orquestador import atajos_pc
from orquestador.atajos_pc import ACCIONES, AtajosPcError, AtajosPcStore

DEVICE = "dev-pc-1234"
DEFECTOS = ("Ctrl+Alt+N", "Ctrl+Alt+M", "Ctrl+Alt+C", "Ctrl+Alt+V")


def informe(**cambios):
    return [{"accion": a, "atajo": cambios.get(a, d), "defecto": d, "ocupado": False}
            for a, d in zip(ACCIONES, DEFECTOS)]


INFORME = informe()
INFORME_K = informe(notas="Ctrl+Alt+K")


class Banco:
    def __init__(self, ruta=None):
        self.emitidos = []
        self.contador = 0

        def token():
            self.contador += 1
            return f"tok{self.contador}"

        self.cola = asyncio.Queue()
        self.otra = asyncio.Queue()
        self.store = AtajosPcStore(lambda q, item: q.put_nowait(item),
                                   lambda ev, datos: self.emitidos.append((ev, datos)), ruta, token)

    def pedido(self):
        ev, datos = self.cola.get_nowait()
        assert ev == "atajos_pc_pedido"
        return datos


@pytest.fixture
def store(tmp_path):
    b = Banco(tmp_path / "atajos-pc.json")
    b.store.pc_conectada(DEVICE, b.cola)
    return b


def correr(coro):
    return asyncio.run(coro)


def test_sin_pc_da_sin_pc(tmp_path):
    b = Banco(tmp_path / "a.json")

    async def caso():
        with pytest.raises(AtajosPcError) as e:
            await b.store.cambiar("notas", "Ctrl+Alt+K")
        assert e.value.codigo == "sin_pc"

    correr(caso())


def test_pedido_va_solo_a_la_pc(store):
    store.store.pc_desconectada(DEVICE, store.cola)
    store.store.pc_conectada("otro-device-9", store.otra)
    store.store.pc_conectada(DEVICE, store.cola)  # la última conectada es la PC objetivo

    async def caso():
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        p = store.pedido()
        assert set(p) == {"id", "token", "accion", "atajo"}
        assert (p["accion"], p["atajo"], p["token"]) == ("notas", "Ctrl+Alt+K", "tok1")
        assert store.otra.empty() and store.cola.empty()
        store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K})
        await t

    correr(caso())


def test_respuesta_ok_resuelve_y_guarda_informe(store, tmp_path):
    async def caso():
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        p = store.pedido()
        assert store.store.resolver(p["id"], DEVICE, p["token"],
                                    {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K})
        assert await t == {"codigo": "ok", "activo": "Ctrl+Alt+K"}

    correr(caso())
    assert store.store.estado()["atajos"] == INFORME_K
    assert store.emitidos[-1] == ("atajos_pc", {"conectada": True, "atajos": INFORME_K})
    assert json.loads((tmp_path / "atajos-pc.json").read_text()) == INFORME_K


def test_duplicado_devuelve_otra(store):
    async def caso():
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+V"))
        await asyncio.sleep(0)
        p = store.pedido()
        store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "duplicado", "otra": "guia", "atajos": INFORME})
        assert await t == {"codigo": "duplicado", "otra": "guia"}

    correr(caso())


def test_resultado_invalido_da_fallo_pc(store):
    async def caso():
        store.store.informar(DEVICE, INFORME)
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        p = store.pedido()
        assert store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "raro"})
        assert await t == {"codigo": "fallo_pc"}

    correr(caso())
    assert store.store.estado()["atajos"] == INFORME


def test_segundo_pedido_da_en_curso(store):
    async def caso():
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        with pytest.raises(AtajosPcError) as e:
            await store.store.cambiar("guia", "Ctrl+Alt+J")
        assert e.value.codigo == "en_curso"
        p = store.pedido()
        store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K})
        assert (await t)["codigo"] == "ok"

    correr(caso())


def test_vence(store, monkeypatch):
    monkeypatch.setattr(atajos_pc, "VENCE_S", 0.05)

    async def caso():
        with pytest.raises(AtajosPcError) as e:
            await store.store.cambiar("notas", "Ctrl+Alt+K")
        assert e.value.codigo == "vencido"
        # el pedido vencido no bloquea al siguiente
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        t.cancel()

    correr(caso())


def test_desconexion_corta_el_pedido_y_conserva_informe(store):
    async def caso():
        store.store.informar(DEVICE, INFORME)
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        store.store.pc_desconectada(DEVICE, store.cola)
        with pytest.raises(AtajosPcError) as e:
            await asyncio.wait_for(t, 1)
        assert e.value.codigo == "sin_pc"
        with pytest.raises(AtajosPcError) as e:
            await store.store.cambiar("notas", "Ctrl+Alt+K")
        assert e.value.codigo == "sin_pc"

    correr(caso())
    assert store.store.estado() == {"conectada": False, "atajos": INFORME}
    assert store.emitidos[-1] == ("atajos_pc", {"conectada": False, "atajos": INFORME})


def test_informe_solo_de_la_pc(store):
    assert store.store.informar("otro-device-123", INFORME) is False
    assert store.store.estado()["atajos"] is None


@pytest.mark.parametrize("malo", [
    INFORME + [INFORME[0]],
    [INFORME[0]] * 4,
    informe(notas="Win+K"),
    [{**INFORME[0], "ocupado": "no"}] + INFORME[1:],
    "nada",
    None,
])
def test_informe_invalido_no_pisa(store, malo):
    store.store.informar(DEVICE, INFORME_K)
    with pytest.raises(ValueError):
        store.store.informar(DEVICE, malo)
    assert store.store.estado()["atajos"] == INFORME_K


def test_token_o_device_equivocado_no_resuelve(store):
    async def caso():
        t = asyncio.ensure_future(store.store.cambiar("notas", "Ctrl+Alt+K"))
        await asyncio.sleep(0)
        p = store.pedido()
        ok = {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K}
        assert not store.store.resolver(p["id"], DEVICE, "malo", ok)
        assert not store.store.resolver(p["id"], "otro-device-123", p["token"], ok)
        assert not store.store.resolver("nada", DEVICE, p["token"], ok)
        assert store.store.resolver(p["id"], DEVICE, p["token"], ok)
        assert not store.store.resolver(p["id"], DEVICE, p["token"], ok)
        await t

    correr(caso())


def test_informe_persiste_entre_reinicios(tmp_path):
    ruta = tmp_path / "a.json"
    b = Banco(ruta)
    b.store.pc_conectada(DEVICE, b.cola)
    b.store.informar(DEVICE, INFORME_K)
    nuevo = Banco(ruta)
    assert nuevo.store.estado() == {"conectada": False, "atajos": INFORME_K}


def test_archivo_roto_da_sin_informe(tmp_path):
    ruta = tmp_path / "a.json"
    ruta.write_text("{")
    assert Banco(ruta).store.estado() == {"conectada": False, "atajos": None}
    ruta.write_text(json.dumps([{"accion": "notas"}]))
    assert Banco(ruta).store.estado() == {"conectada": False, "atajos": None}


def test_si_el_destino_se_va_sigue_andando_con_otro_notch(store):
    store.store.pc_desconectada(DEVICE, store.cola)
    store.store.pc_conectada("notch-uno-1", store.otra)
    store.store.pc_conectada("notch-dos-2", store.cola)
    store.store.pc_desconectada("notch-dos-2", store.cola)
    assert store.store.pc_objetivo() == "notch-uno-1"
    assert store.store.informar("notch-uno-1", INFORME_K)


def test_respuesta_tardia_valida_actualiza_el_informe_y_avisa(store, monkeypatch):
    monkeypatch.setattr(atajos_pc, "VENCE_S", 0.05)

    async def caso():
        with pytest.raises(AtajosPcError):
            await store.store.cambiar("notas", "Ctrl+Alt+K")
        p = store.pedido()
        store.emitidos.clear()
        assert store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K})
        assert store.store.estado()["atajos"] == INFORME_K
        assert store.emitidos and store.emitidos[-1][0] == "atajos_pc"
        # una sola vez, y con token o device ajenos no
        assert not store.store.resolver(p["id"], DEVICE, p["token"], {"codigo": "ok", "atajos": INFORME_K})

    correr(caso())


def test_respuesta_tardia_con_otro_token_o_device_se_descarta(store, monkeypatch):
    monkeypatch.setattr(atajos_pc, "VENCE_S", 0.05)

    async def caso():
        with pytest.raises(AtajosPcError):
            await store.store.cambiar("notas", "Ctrl+Alt+K")
        p = store.pedido()
        r = {"codigo": "ok", "activo": "Ctrl+Alt+K", "atajos": INFORME_K}
        assert not store.store.resolver(p["id"], DEVICE, "falso", r)
        assert not store.store.resolver(p["id"], "otro-device-9", p["token"], r)
        assert store.store.estado()["atajos"] is None

    correr(caso())
