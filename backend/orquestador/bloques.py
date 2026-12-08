"""Bloques de los mensajes de Claude (```estado, ```opciones, ```diagrama, ```pruebas, ```comando...).

Es el único lugar que sabe cercar un bloque y leer su JSON, y que guarda los límites de cada tipo:
`LIMITES` es la fuente única y se exporta a `bloques_limites.json` (lo lee el test de contrato del front;
`test_bloques.py` falla si el JSON y la tabla se separan). Cada módulo sigue normalizando el contenido de
su tipo (opciones, pruebas, diagramas); acá solo está lo común.
"""
import json
import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Callable, Optional

from .legado import LEGACY_FENCE

# Un número o lista por tipo de bloque. Lo que recorta el front (segments.ts, toOpciones) tiene que coincidir.
LIMITES = {
    "estado": {"campos": ["hizo", "falta", "pide"], "chars": 120},
    "opciones": {"max_opciones": 6, "label": 80, "detalle": 200, "pregunta": 300},
    "pruebas": {"titulo": 100, "resumen": 300, "casos": 60, "nombre": 120, "detalle": 400, "evidencia": 500,
                "resultados": ["ok", "falla", "omitida"]},
    "diagrama": {"bytes": 64 * 1024, "nodos": 200, "conexiones": 400, "titulo": 120},
    "comando": {"por_mensaje": 20, "largo": 500},
    "formulario": {"campos": 8, "opciones": 6, "titulo": 100, "pregunta": 300},
    "plan": {"pasos": 12, "texto": 100, "titulo": 100},
    "kanban": {"columnas": 6, "tarjetas": 20, "titulo": 100, "nombre": 40, "texto": 120, "detalle": 200},
    "timeline": {"hitos": 20, "titulo": 100, "texto": 120, "fecha": 40, "detalle": 200,
                 "estados": ["hecho", "en_curso", "pendiente"]},
    "grafico": {"etiquetas": 12, "series": 4, "porciones": 6, "titulo": 100, "etiqueta": 30, "nombre": 40, "unidad": 12, "valor": 10**15,
                "tipos": ["barras", "lineas", "torta"]},
    "guia": {"texto_paso": 120},
    "copiloto": {"texto": 1200, "archivos": 8, "archivo": 200},
}

# Los tipos de tarjeta que reconoce el front: un bloque de otro tipo no es una tarjeta.
TIPOS_TARJETA = ("opciones", "diagrama", "pregunta", "aviso", "estado", "pruebas", "comando", "formulario", "plan",
                 "kanban", "timeline", "grafico")

_FENCE_ABRE = re.compile(r"(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*([^\n]*)\n")


@dataclass
class Bloque:
    tipo: str      # el tipo pedido, en minúsculas ("" en `primer_nivel`)
    info: str      # en `de_tipos`, el tipo tal como se escribió (con su caja); en `primer_nivel`, todo lo que sigue al fence
    fence: str     # los ``` o ~~~ de la apertura
    inicio: int    # donde empieza la línea de apertura (sin el salto previo)
    abre: int      # donde empieza el cuerpo
    cuerpo: str
    cerrado: bool
    fin: int       # donde termina el bloque (con su cierre); un bloque sin cerrar llega al final


@lru_cache(maxsize=None)
def _cierre(char: str, largo: int):
    return re.compile(r"\n[ \t]*" + char + "{%d,}[ \t]*(?=\n|$)" % largo)


@lru_cache(maxsize=None)
def _cierre_permisivo(char: str, largo: int):
    # Además de la línea propia, un fence pegado al final del JSON (`}```` o `]```).
    return re.compile(r"(?:\n[ \t]*|(?<=[}\]])[ \t]*)" + char + "{%d,}(?:[ \t]*(?=\n|$))?" % largo)


def _cerrar(text: str, m, fence: str, permisivo: bool = False):
    """(cuerpo, cerrado, fin) del bloque abierto por `m`: cierra con otra línea de ≥ el largo del fence, del mismo tipo."""
    char = "`" if fence[0] == "`" else "~"
    if permisivo:
        # Desde el salto de línea de la apertura: un bloque vacío cierra en la línea siguiente.
        c = _cierre_permisivo(char, len(fence)).search(text, m.end() - 1)
        if c:
            return text[m.end():max(m.end(), c.start())], True, c.end()
        return text[m.end():], False, len(text)
    c = _cierre(char, len(fence)).search(text, m.end() - 1)
    if c:
        return text[m.end():c.start()], True, c.end()
    return text[m.end():], False, len(text)


@lru_cache(maxsize=None)
def _abre(tipos: tuple, legado: bool, permisivo: bool = False):
    nombres = "|".join(tipos + ((LEGACY_FENCE,) if legado else ()))
    inicio = "()" if permisivo else "(^|\n)"
    return re.compile(inicio + r"[ \t]*(`{3,}|~{3,})[ \t]*(%s)\b[^\n]*\n" % nombres, re.I)


def de_tipos(text: str, tipos: tuple, legado: bool = False,
             saltar: Optional[Callable] = None, permisivo: bool = False) -> list:
    """Cada bloque cuyo tipo está en `tipos` (`legado`: también el nombre viejo de los diagramas), en orden.
    `saltar(m)` con True ignora esa apertura y sigue buscando desde su cuerpo (un ejemplo citado).
    `permisivo` (copiloto y guía, que leen la respuesta de un modelo): la apertura puede ir a mitad de línea, el
    cierre puede ir pegado al final del JSON (`}```) y un bloque sin cerrar se descarta en vez de llegar al final."""
    out = []
    pos = 0
    abre = _abre(tuple(tipos), legado, permisivo)
    while True:
        m = abre.search(text, pos)
        if not m:
            return out
        if saltar is not None and saltar(m):
            pos = m.end() - 1
            continue
        cuerpo, cerrado, fin = _cerrar(text, m, m.group(2), permisivo)
        if permisivo and not cerrado:
            return out
        out.append(Bloque(m.group(3).lower(), m.group(3), m.group(2), m.start() + len(m.group(1)), m.end(),
                          cuerpo, cerrado, fin))
        pos = fin


def primer_nivel(text: str) -> list:
    """Todos los bloques de código de primer nivel (uno dentro de otro no cuenta), con su `info`."""
    out = []
    pos = 0
    while True:
        m = _FENCE_ABRE.search(text, pos)
        if not m:
            return out
        cuerpo, cerrado, fin = _cerrar(text, m, m.group(2))
        out.append(Bloque("", m.group(3), m.group(2), m.start() + len(m.group(1)), m.end(), cuerpo, cerrado, fin))
        pos = fin


def lenient_json(src: str):
    """El JSON de `src`, tolerando comillas tipográficas y comas finales; None si no se puede leer."""
    body = src.strip()
    try:
        return json.loads(body)
    except ValueError:
        pass
    repaired = re.sub(r",\s*([}\]])", r"\1", body.replace("“", '"').replace("”", '"').replace("‘", "'").replace("’", "'"))
    try:
        return json.loads(repaired)
    except ValueError:
        return None
