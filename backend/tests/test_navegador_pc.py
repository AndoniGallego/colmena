from __future__ import annotations

import asyncio
import base64
import json
import os
import struct
import zlib

import pytest

from orquestador.imagen_pc import Imagen
from orquestador.navegador_pc import (
    CAPTURAS_MAX,
    INACTIVIDAD_DUENO_S,
    LECTURA_VIDA_S,
    VENCE,
    NavegadorError,
    NavegadorStore,
    crear_manejador,
    es_url_local,
    guardar_captura,
    url_auditoria,
    validar_args,
    validar_respuesta,
    validar_url,
)

DEVICE = "dev"
ARGS = {"clic": {"x": 1, "y": 1}, "escribir": {"texto": "hola"}, "tecla": {"nombre": "Enter"},
        "ir": {"url": "http://localhost:8080/"}}


def png(ancho: int, alto: int) -> bytes:
    def trozo(tipo: bytes, datos: bytes) -> bytes:
        return struct.pack(">I", len(datos)) + tipo + datos + struct.pack(">I", zlib.crc32(tipo + datos))
    filas = b"".join(b"\x00" + b"\x00\x00\x00" * ancho for _ in range(alto))
    return (b"\x89PNG\r\n\x1a\n" + trozo(b"IHDR", struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0))
            + trozo(b"IDAT", zlib.compress(filas)) + trozo(b"IEND", b""))


def imagen_b64(ancho: int, alto: int) -> dict:
    return {"tipo": "png", "ancho": ancho, "alto": alto, "b64": base64.b64encode(png(ancho, alto)).decode()}


class Reloj:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class Banco:
    def __init__(self, base=None):
        self.reloj = Reloj()
        self.ofrecidos = []
        self.auditadas = []
        self.contador = 0

        def token():
            self.contador += 1
            return f"tok{self.contador}"

        def guardar(img):
            if base is None:
                raise OSError("sin carpeta")
            return guardar_captura(base, img)

        self.store = NavegadorStore(lambda cola, ev: self.ofrecidos.append((cola, ev)), auditar=self.auditadas.append,
                                    guardar_captura=guardar, clock=self.reloj, token=token)

    @property
    def eventos(self):
        return [ev for _, ev in self.ofrecidos]

    def ultimo(self):
        return self.ofrecidos[-1][1][1]

    async def responder(self, op, resultado, sesion="w1:p1", args=None):
        tarea = asyncio.ensure_future(self.store.pedir(sesion, "Tienda", op, ARGS.get(op, {}) if args is None else args))
        await asyncio.sleep(0)
        ev = self.ultimo()
        assert ev["op"] == op
        assert self.store.resolver(ev["id"], DEVICE, ev["token"], resultado)
        return await tarea


def con_pc(base=None):
    b = Banco(base)
    b.store.pc_conectada(DEVICE, "q1")
    return b


async def en_local(base=None):
    b = con_pc(base)
    await b.responder("estado", {"url": "http://localhost:8080/", "titulo": "Tienda", "abierta": True})
    return b


def correr(coro):
    return asyncio.run(coro)


def test_url_local_solo_tres_hosts():
    assert es_url_local("http://localhost:8080/") and es_url_local("https://[::1]/") and es_url_local("http://127.0.0.1/")
    assert not es_url_local("http://localhost.evil.com/") and not es_url_local("http://u:p@localhost/")
    assert not es_url_local("about:blank") and not es_url_local("http://127.0.0.2/") and not es_url_local(None)


def test_validar_url_y_auditoria():
    assert validar_url(" http://localhost:8080/a ") == "http://localhost:8080/a"
    for mala in ("javascript:alert(1)", "http://u:p@x/", "http://x/\na","file:///etc/passwd", "", 3):
        with pytest.raises(ValueError):
            validar_url(mala)
    assert url_auditoria("http://localhost:8080/reset/abc?t=1#x") == "http://localhost:8080"


def test_validar_args():
    assert validar_args("clic", {"n": 3}) == {"n": 3}
    assert validar_args("clic", {"x": 10, "y": 20.5}) == {"x": 10, "y": 20.5}
    assert validar_args("tecla", {"nombre": "Enter"}) == {"nombre": "Enter"}
    for op, args in (("clic", {}), ("clic", {"n": 0}), ("clic", {"x": -1, "y": 1}), ("clic", {"n": True}),
                     ("tecla", {"nombre": "F12"}), ("escribir", {"texto": "a\nb"}), ("escribir", {"texto": ""}),
                     ("escribir", {"texto": "x" * 4097}), ("ir", {"url": "ftp://x/"}), ("borrar", {})):
        with pytest.raises(ValueError):
            validar_args(op, args)


def test_validar_respuesta():
    assert validar_respuesta("clic", {"error": "no_local", "url": "https://x/"}) == {"error": "no_local", "url": "https://x/"}
    with pytest.raises(ValueError):
        validar_respuesta("clic", {"error": "raro"})
    with pytest.raises(ValueError):
        validar_respuesta("estado", {"url": "", "titulo": ""})
    leer = validar_respuesta("leer", {"url": "http://localhost/", "titulo": "T", "lectura": "L1", "texto": "a\nb",
                                      "elementos": [{"n": 1, "rol": "button", "nombre": "Ok"}]})
    assert leer["texto"] == "a\nb" and leer["elementos"][0]["nombre"] == "Ok"


def test_ir_externo_se_rechaza_en_el_backend():
    async def go():
        b = con_pc()
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w1:p1", "Tienda", "ir", {"url": "https://ejemplo.com/"})
        assert e.value.codigo == "no_local" and b.eventos == []
    correr(go())


def test_manejo_sobre_pagina_externa_no_sale():
    async def go():
        b = con_pc()
        await b.responder("estado", {"url": "https://ejemplo.com/", "titulo": "x", "abierta": True})
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "clic", {"x": 1, "y": 1}))
        await _responder_ultimo(b, "estado", {"url": "https://ejemplo.com/", "titulo": "x", "abierta": True})
        with pytest.raises(NavegadorError, match="localhost"):
            await tarea
        assert b.ultimo()["op"] == "estado"
    correr(go())


def test_manejo_sin_url_conocida_pide_estado_primero():
    async def go():
        b = con_pc()
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "clic", {"x": 1, "y": 1}))
        await asyncio.sleep(0)
        ev = b.ultimo()
        assert ev["op"] == "estado"
        b.store.resolver(ev["id"], DEVICE, ev["token"], {"url": "", "titulo": "", "abierta": False})
        with pytest.raises(NavegadorError) as e:
            await tarea
        assert e.value.codigo == "sin_ventana"
    correr(go())


def test_ir_que_termina_afuera_bloquea_manejo():
    async def go():
        b = con_pc()
        with pytest.raises(NavegadorError) as e:
            await b.responder("ir", {"error": "no_local", "url": "https://login.externo.com/"})
        assert e.value.codigo == "no_local"
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "tecla", {"nombre": "Enter"}))
        await _responder_ultimo(b, "estado", {"url": "https://login.externo.com/", "titulo": "", "abierta": True})
        with pytest.raises(NavegadorError) as e:
            await tarea
        assert e.value.codigo == "no_local"
        datos = await b.responder("leer", {"url": "https://login.externo.com/", "titulo": "", "lectura": "L1",
                                           "texto": "", "elementos": []})
        assert datos["texto"] == ""
    correr(go())


def test_otra_sesion_recibe_ocupado():
    async def go():
        b = await en_local()
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""}, sesion="w1:p1")
        assert b.store.dueno() == ("w1:p1", "Tienda")
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w2:p1", "Otra", "clic", {"x": 1, "y": 1})
        assert e.value.codigo == "ocupado"
        datos = await b.responder("leer", {"url": "http://localhost/", "titulo": "", "lectura": "L2", "texto": "hola",
                                           "elementos": []}, sesion="w2:p1")
        assert datos["texto"] == "hola"
    correr(go())


def test_dueno_vence_por_inactividad():
    async def go():
        b = await en_local()
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""})
        b.reloj.t += INACTIVIDAD_DUENO_S + 1
        assert b.store.dueno() is None
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""}, sesion="w2:p1")
    correr(go())


def test_frenar_corta_pedido_en_curso():
    async def go():
        b = await en_local()
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "ir", {"url": "http://localhost:1/"}))
        await asyncio.sleep(0)
        assert b.store.frenar("otro") is False
        assert b.store.frenar(DEVICE) is True
        with pytest.raises(NavegadorError) as e:
            await tarea
        assert e.value.codigo == "frenado"
        assert b.store.dueno() is None
    correr(go())


def test_error_frenado_de_la_pc_libera_dueno():
    async def go():
        b = await en_local()
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""})
        with pytest.raises(NavegadorError, match="Frenar"):
            await b.responder("clic", {"error": "frenado"})
        assert b.store.dueno() is None
    correr(go())


def test_desconexion_libera_dueno():
    async def go():
        b = await en_local()
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""})
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "clic", {"x": 2, "y": 2}))
        await asyncio.sleep(0)
        b.store.pc_desconectada(DEVICE, "q1")
        with pytest.raises(NavegadorError) as e:
            await tarea
        assert e.value.codigo == "sin_pc" and b.store.dueno() is None
        b.store.pc_conectada(DEVICE, "q1")
        await b.responder("estado", {"url": "http://localhost/", "titulo": "", "abierta": True}, sesion="w2:p1")
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""}, sesion="w2:p1")
    correr(go())


def test_respuesta_con_token_malo_no_resuelve():
    async def go():
        b = con_pc()
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "estado", {}))
        await asyncio.sleep(0)
        ev = b.ultimo()
        assert b.store.op_de(ev["id"]) == "estado"
        assert b.store.resolver(ev["id"], DEVICE, "otro", {"url": "", "titulo": "", "abierta": False}) is False
        assert b.store.resolver(ev["id"], "otro-dev", ev["token"], {"url": "", "titulo": "", "abierta": False}) is False
        assert b.store.resolver(ev["id"], DEVICE, ev["token"], {"url": "", "titulo": "", "abierta": False}) is True
        assert (await tarea)["abierta"] is False
    correr(go())


def test_clic_por_indice_lleva_la_lectura():
    async def go():
        b = await en_local()
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w1:p1", "Tienda", "clic", {"n": 2})
        assert e.value.codigo == "lectura_vieja"
        await b.responder("leer", {"url": "http://localhost/", "titulo": "", "lectura": "L7", "texto": "",
                                   "elementos": []})
        await b.responder("clic", {"url": "http://localhost/", "titulo": ""}, args={"n": 2})
        assert b.eventos[-1][1]["args"] == {"n": 2, "lectura": "L7"}
        b.reloj.t += LECTURA_VIDA_S + 1
        with pytest.raises(NavegadorError, match="leé"):
            await b.store.pedir("w1:p1", "Tienda", "clic", {"n": 2})
    correr(go())


def test_lectura_vieja_de_la_pc_borra_la_lectura():
    async def go():
        b = await en_local()
        await b.responder("leer", {"url": "http://localhost/", "titulo": "", "lectura": "L7", "texto": "",
                                   "elementos": []})
        with pytest.raises(NavegadorError):
            await b.responder("clic", {"error": "lectura_vieja"}, args={"n": 1})
        antes = len(b.eventos)
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w1:p1", "Tienda", "clic", {"n": 1})
        assert e.value.codigo == "lectura_vieja" and len(b.eventos) == antes
    correr(go())


def test_captura_se_guarda_y_devuelve_ruta(tmp_path):
    async def go():
        b = con_pc(tmp_path)
        datos = await b.responder("captura", {"url": "https://x/", "titulo": "X", "imagen": imagen_b64(2, 2)})
        ruta = datos["ruta"]
        assert ruta.startswith(str(tmp_path / "navegador-capturas" / "cap-")) and ruta.endswith(".png")
        assert set(datos) == {"url", "titulo", "ruta"}
        with pytest.raises(NavegadorError) as e:
            await b.responder("captura", {"url": "https://x/", "titulo": "X", "imagen": imagen_b64(1600, 1)})
        assert e.value.codigo == "fallo_pc"
    correr(go())


def test_guardar_captura_deja_las_ultimas_20(tmp_path):
    img = Imagen(png(1, 1), "png", 1, 1)
    rutas = [guardar_captura(tmp_path, img) for _ in range(CAPTURAS_MAX + 5)]
    carpeta = tmp_path / "navegador-capturas"
    assert len(list(carpeta.iterdir())) == CAPTURAS_MAX
    assert rutas[-1].exists() and not rutas[0].exists()
    assert (carpeta.stat().st_mode & 0o777) == 0o700


def test_guardar_captura_borra_la_mas_vieja_aunque_empaten_las_fechas(tmp_path):
    img = Imagen(png(1, 1), "png", 1, 1)
    carpeta = tmp_path / "navegador-capturas"
    rutas = []
    for _ in range(CAPTURAS_MAX + 5):
        rutas.append(guardar_captura(tmp_path, img))
        for p in carpeta.iterdir():
            os.utime(p, ns=(1_000_000_000, 1_000_000_000))
    assert sorted(carpeta.iterdir()) == sorted(rutas[-CAPTURAS_MAX:])


def test_auditoria_de_manejo_sin_texto_ni_query():
    async def go():
        b = await en_local()
        await b.responder("escribir", {"url": "http://localhost:8080/login?token=abc", "titulo": ""},
                          args={"texto": "clave123"})
        fila = b.auditadas[-1]
        assert fila["accion"] == "navegador_escribir" and fila["url"] == "http://localhost:8080"
        assert fila["sesion"] == "w1:p1" and fila["resultado"] == "ok"
        assert "clave123" not in json.dumps(fila) and "token" not in json.dumps(fila)
        await b.responder("leer", {"url": "http://localhost/", "titulo": "", "lectura": "L1", "texto": "",
                                   "elementos": []})
        assert b.auditadas[-1]["accion"] == "navegador_escribir"
    correr(go())


def test_estado_sin_pc_es_sin_pc():
    async def go():
        b = Banco()
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w1:p1", "Tienda", "estado", {})
        assert e.value.codigo == "sin_pc"
    correr(go())


def test_vence_si_la_pc_no_contesta(monkeypatch):
    vistos = []

    async def falso_wait_for(fut, timeout):
        vistos.append(timeout)
        raise asyncio.TimeoutError

    async def go():
        b = await en_local()
        monkeypatch.setattr("orquestador.navegador_pc.asyncio.wait_for", falso_wait_for)
        with pytest.raises(NavegadorError) as e:
            await b.store.pedir("w1:p1", "Tienda", "ir", {"url": "http://localhost:1/"})
        assert e.value.codigo == "vencido" and vistos == [VENCE["ir"]]
        with pytest.raises(NavegadorError):
            await b.store.pedir("w1:p1", "Tienda", "atras", {})
        assert vistos[-1] == VENCE["atras"]
    correr(go())


def test_manejador_valida_y_traduce_errores():
    async def go():
        b = con_pc()
        manejar = crear_manejador(b.store, lambda: None)
        assert (await manejar({"op": "borrar", "sesion": "w1:p1", "args": {}}))["error"] == "invalido"
        assert (await manejar({"op": "clic", "sesion": "w1:p1", "args": {}}))["error"] == "invalido"
        r = await manejar({"op": "ir", "sesion": "w1:p1", "args": {"url": "https://ejemplo.com/"}})
        assert r == {"ok": False, "error": "no_local", "mensaje": r["mensaje"]} and "localhost" in r["mensaje"]
    correr(go())


async def _responder_ultimo(b, op, resultado):
    await asyncio.sleep(0)
    ev = b.ultimo()
    assert ev["op"] == op
    assert b.store.resolver(ev["id"], DEVICE, ev["token"], resultado)


def test_url_vieja_externa_se_refresca_antes_de_rechazar():
    async def go():
        b = con_pc()
        await b.responder("estado", {"url": "https://ejemplo.com/", "titulo": "x", "abierta": True})
        # Ando escribió localhost en la barra: la sesión no lo sabe, el backend pregunta antes de rechazar.
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "clic", {"x": 1, "y": 1}))
        await _responder_ultimo(b, "estado", {"url": "http://localhost:8080/", "titulo": "T", "abierta": True})
        await _responder_ultimo(b, "clic", {"url": "http://localhost:8080/", "titulo": "T"})
        assert (await tarea)["url"] == "http://localhost:8080/"
    correr(go())


def test_ir_desde_url_vieja_externa_se_refresca():
    async def go():
        b = con_pc()
        await b.responder("estado", {"url": "https://ejemplo.com/", "titulo": "x", "abierta": True})
        tarea = asyncio.ensure_future(b.store.pedir("w1:p1", "Tienda", "ir", {"url": "http://localhost:8080/x"}))
        await _responder_ultimo(b, "estado", {"url": "about:blank", "titulo": "", "abierta": True})
        await _responder_ultimo(b, "ir", {"url": "http://localhost:8080/x", "titulo": "T"})
        assert (await tarea)["url"] == "http://localhost:8080/x"
    correr(go())


def test_atras_e_ir_le_dan_a_la_pc_tiempo_de_sobra():
    # La PC espera la carga hasta 15 s (TOPE_CARGA en navegador.rs): el backend tiene que esperar más.
    assert VENCE["ir"] >= 25 and VENCE["atras"] >= 25
