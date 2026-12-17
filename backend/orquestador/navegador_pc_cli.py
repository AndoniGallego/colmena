"""`orquestador navegador <op>`: maneja el Navegador de Colmena en la PC desde una sesión."""

import argparse
import json
import sys
from typing import Any, Optional

from .navegador_pc import MENSAJES as MENSAJES_STORE
from .navegador_pc import TECLAS, VENCE, VENCE_S
from .canal_cli import hablar as _hablar
from .rutas import socket_navegador

MENSAJES = {
    **MENSAJES_STORE,
    "offline": "Colmena no está andando.",
    "sin_ventana": "El Navegador de Colmena no está abierto en la PC. Pedile a Ando que abra el Navegador desde la app de Windows.",
    "sin_pc": "La app de Colmena en la PC no está conectada. Pedile a Ando que la abra.",
}
CODIGOS_SALIDA = {
    "offline": 1,
    "invalido": 2,
    "sin_pc": 4,
    "sin_ventana": 8,
    "ocupado": 9,
    "en_curso": 9,
    "vencido": 10,
    "fallo_pc": 11,
    "frenado": 12,
    "no_local": 13,
    "password": 14,
    "lectura_vieja": 15,
    "sin_foco": 16,
    "sin_elemento": 17,
}
# Mensajes del backend que traen el dato útil (quién ocupa, qué no cumplió el pedido).
CON_MENSAJE_DEL_BACKEND = frozenset({"invalido", "ocupado"})


def timeout_para(op: str) -> float:
    return VENCE.get(op, VENCE_S) + 5.0


def _numero(v: str) -> float:
    n = float(v)
    return int(n) if n.is_integer() else n


def _construir_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="orquestador navegador")
    sub = p.add_subparsers(dest="op", required=True)
    for op in ("estado", "leer", "captura", "consola", "atras"):
        sub.add_parser(op)
    sub.add_parser("ir").add_argument("url")
    c = sub.add_parser("clic", help="clic N (número de la última lectura) o clic X Y (píxeles de la captura)")
    c.add_argument("coords", nargs="+", type=_numero)
    sub.add_parser("escribir").add_argument("texto")
    sub.add_parser("tecla").add_argument("nombre", choices=sorted(TECLAS))
    return p


def _args(ns: argparse.Namespace) -> dict:
    if ns.op == "ir":
        return {"url": ns.url}
    if ns.op == "clic":
        if len(ns.coords) == 1 and isinstance(ns.coords[0], int):
            return {"n": ns.coords[0]}
        if len(ns.coords) == 2:
            return {"x": ns.coords[0], "y": ns.coords[1]}
        raise ValueError("Usá clic N (número de la lectura) o clic X Y.")
    if ns.op == "escribir":
        return {"texto": ns.texto}
    if ns.op == "tecla":
        return {"nombre": ns.nombre}
    return {}


def _salida(op: str, datos: Any) -> str:
    datos = datos if isinstance(datos, dict) else {}
    if op in ("estado", "leer", "consola"):
        return json.dumps(datos, ensure_ascii=False)
    if op == "captura":
        return str(datos.get("ruta", ""))
    return f"ok {datos.get('url', '')}".rstrip()


def _fallar(codigo: str, mensaje: Optional[str] = None) -> int:
    print(mensaje or MENSAJES.get(codigo, codigo), file=sys.stderr)
    return CODIGOS_SALIDA.get(codigo, 2)


def main_navegador(argv: list[str], environ: Optional[dict] = None) -> int:
    import os

    env = environ if environ is not None else os.environ
    try:
        ns = _construir_parser().parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    sesion = env.get("COLMENA_SESION")
    if not sesion:
        return _fallar("invalido", "El navegador se usa solo desde una sesión de Colmena.")
    try:
        args = _args(ns)
    except ValueError as e:
        return _fallar("invalido", str(e))
    resp, falla = _hablar(socket_navegador(env), {"op": ns.op, "sesion": sesion, "args": args}, timeout_para(ns.op))
    if falla:
        return _fallar(falla)
    if not isinstance(resp, dict):
        return _fallar("offline")
    if resp.get("ok"):
        print(_salida(ns.op, resp.get("datos")))
        return 0
    codigo = str(resp.get("error") or "invalido")
    mensaje = resp.get("mensaje") if codigo in CON_MENSAJE_DEL_BACKEND else None
    return _fallar(codigo, mensaje)
