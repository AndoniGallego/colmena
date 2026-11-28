"""Caracterización de las rutas de create_app: método, path, endpoint y dependencias de seguridad.

El archivo fixtures/rutas_api.txt fija el conjunto de rutas y el orden relativo de las que pueden
solaparse (path con parámetros contra uno fijo, mismo método). Partir app.py en routers no debe cambiarlo.
Las rutas de las piezas (orquestador.piezas.*) quedan afuera: son opcionales y algunas no se publican.
Regenerar a propósito: RUTAS_ACTUALIZAR=1 uv run pytest backend/tests/test_rutas_api.py
"""
import os
import re
from pathlib import Path

from fastapi.routing import APIRoute

FIJO = Path(__file__).parent / "fixtures" / "rutas_api.txt"


def _nombre(call) -> str:
    return getattr(call, "__qualname__", None) or getattr(call, "__name__", None) or type(call).__name__


def _dependencias(dependant) -> list:
    nombres = []
    for sub in dependant.dependencies:
        nombres.append(_nombre(sub.call))
        nombres.extend(_dependencias(sub))
    return nombres


def _planas(candidatos) -> list:
    """Aplana las rutas (también las de routers incluidos) en el orden en que se prueban."""
    for c in candidatos:
        if hasattr(c, "effective_candidates"):
            yield from _planas(c.effective_candidates())
        else:
            yield c


def _de_pieza(ruta) -> bool:
    for r in (ruta, getattr(ruta, "original_route", None), getattr(ruta, "starlette_route", None)):
        modulo = getattr(getattr(r, "endpoint", None), "__module__", "") or ""
        if modulo.startswith("orquestador.piezas."):
            return True
    return False


def _entradas(app) -> list:
    salida = []
    for ruta in _planas(app.routes):
        if _de_pieza(ruta):
            continue
        original = getattr(ruta, "original_route", ruta)
        if isinstance(original, APIRoute):
            metodos = sorted(ruta.methods or [])
            deps = set(_dependencias(ruta.dependant)) | {_nombre(d.dependency) for d in ruta.dependencies}
            path, name = ruta.path, ruta.name
        else:
            star = getattr(ruta, "starlette_route", None) or ruta
            metodos = sorted(getattr(star, "methods", None) or ["WS" if "WebSocket" in type(star).__name__ else type(star).__name__.upper()])
            dependant = getattr(star, "dependant", None)
            deps = set(_dependencias(dependant)) if dependant else set()
            path, name = getattr(star, "path", ""), getattr(star, "name", "")
        for metodo in metodos:
            salida.append((metodo, path, name, tuple(sorted(deps))))
    return salida


def _regex(path: str):
    return re.compile("^" + re.sub(r"\{[^}]+\}", "[^/]+", re.sub(r"\{[^}:]+:path\}", ".+", path)) + "$")


def _concreto(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "x", path)


def _orden_solapadas(entradas) -> list:
    pares = []
    for i, (m1, p1, *_r1) in enumerate(entradas):
        for m2, p2, *_r2 in entradas[i + 1:]:
            if m1 != m2 or p1 == p2:
                continue
            if _regex(p2).match(_concreto(p1)) or _regex(p1).match(_concreto(p2)):
                pares.append(f"{m1} {p1} < {p2}")
    return pares


def _texto(app) -> str:
    entradas = _entradas(app)
    lineas = ["# rutas (conjunto ordenado)"]
    lineas += [f"{m} {p} {n} [{', '.join(d)}]" for m, p, n, d in sorted(entradas, key=lambda e: (e[1], e[0], e[2]))]
    lineas.append("# orden relativo de rutas solapadas")
    lineas += sorted(set(_orden_solapadas(entradas)))
    return "\n".join(lineas) + "\n"


def test_rutas_de_create_app_no_cambian(app):
    actual = _texto(app)
    if os.environ.get("RUTAS_ACTUALIZAR") == "1":
        FIJO.write_text(actual)
    assert actual == FIJO.read_text()
