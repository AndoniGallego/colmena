"""Copia recortada de una sesión Claude hasta un mensaje, para seguirla en otra pestaña.

Regla validada con `claude -p --resume` sobre copias reales (con y sin compactación):
se conservan las líneas de conversación (`user`, `assistant`, `attachment`, `system`) en la
cadena de ancestros del corte, siguiendo `parentUuid` y, en el borde de una compactación,
`logicalParentUuid`. A esa cadena se suman, sin pasar del corte, las otras partes de cada
mensaje de Claude que ya está en ella (mismo `message.id`), los `tool_result` de sus
herramientas (las paralelas quedan en ramas hermanas) y los ancestros que esas líneas
necesiten. También se conservan los metadatos `mode`, `permission-mode` y `ai-title`.
El resto (`api-request*`, `queue-operation`, `file-history-*`, `last-prompt`, `cost-state`,
ramas descartadas...) no hace falta para retomar.

El corte no puede dejar una herramienta sin su resultado: si la línea del corte trae texto y
`tool_use`, la copia saca los `tool_use` de esa línea; si solo trae herramientas, o si queda
alguna anterior cuyo resultado llega después del corte, el corte es inválido.

El archivo se lee dos veces en streaming: la primera arma un índice chico por línea y la
segunda escribe solo las elegidas. Las líneas de ruido se descartan por su prefijo crudo,
sin parsearlas.
"""
from __future__ import annotations

import json
import os
import re
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Optional

TIPOS_CADENA = frozenset({"user", "assistant", "attachment", "system"})
TIPOS_META = frozenset({"mode", "permission-mode", "ai-title"})
_PREFIJO_TIPO = re.compile(rb'\{"type":\s?"([^"]*)"')


class CorteInexistente(LookupError):
    pass


class CorteInvalido(ValueError):
    pass


def _nuevo_sid() -> str:
    return str(uuid.uuid4())


@dataclass
class _Nodo:
    idx: int
    tipo: str
    padre: Optional[str]
    mid: Optional[str] = None
    usos: tuple = ()
    resultados: tuple = ()
    solo_herramientas: bool = False


@dataclass
class Plan:
    corte_idx: int
    elegidas: set = field(default_factory=set)
    metas: set = field(default_factory=set)


def _bytes(raw) -> bytes:
    return raw if isinstance(raw, bytes) else raw.encode("utf-8")


def _tipo_crudo(raw: bytes) -> Optional[str]:
    """Tipo de una línea que empieza con `{"type":"…"`; None si el tipo no va primero."""
    m = _PREFIJO_TIPO.match(raw)
    return m.group(1).decode("ascii", "replace") if m else None


def _parsear(raw: bytes) -> Optional[dict]:
    try:
        d = json.loads(raw)
    except ValueError:
        return None
    return d if isinstance(d, dict) else None


def _relevante(raw: bytes) -> bool:
    if not raw.strip():
        return False
    tipo = _tipo_crudo(raw)
    return tipo is None or tipo in TIPOS_CADENA or tipo in TIPOS_META


def _nodo(idx: int, d: dict) -> _Nodo:
    msg = d.get("message") if isinstance(d.get("message"), dict) else {}
    content = msg.get("content") if isinstance(msg.get("content"), list) else []
    bloques = [b for b in content if isinstance(b, dict)]
    usos = tuple(b["id"] for b in bloques if b.get("type") == "tool_use" and isinstance(b.get("id"), str))
    resultados = tuple(b["tool_use_id"] for b in bloques
                       if b.get("type") == "tool_result" and isinstance(b.get("tool_use_id"), str))
    utiles = [b for b in bloques if b.get("type") not in ("tool_use", "thinking", "redacted_thinking")]
    mid = msg.get("id") if d.get("type") == "assistant" and isinstance(msg.get("id"), str) else None
    return _Nodo(idx, d["type"], d.get("parentUuid") or d.get("logicalParentUuid"), mid, usos, resultados,
                 bool(usos) and not utiles)


def planear(lineas: Callable[[], Iterable], corte: str) -> Plan:
    nodos: dict[str, _Nodo] = {}
    metas: set = set()
    for idx, raw in enumerate(lineas()):
        raw = _bytes(raw)
        if not _relevante(raw):
            continue
        d = _parsear(raw)
        if d is None:
            continue
        tipo = d.get("type")
        if tipo in TIPOS_META:
            metas.add(idx)
        elif tipo in TIPOS_CADENA and isinstance(d.get("uuid"), str):
            nodos[d["uuid"]] = _nodo(idx, d)
    if corte not in nodos:
        raise CorteInexistente(corte)
    tope = nodos[corte]
    if tope.tipo == "assistant" and tope.solo_herramientas:
        raise CorteInvalido(corte)

    elegidas: set[str] = set()
    pendientes = [corte]

    def sumar(u: Optional[str]) -> None:
        while isinstance(u, str) and u in nodos and u not in elegidas and nodos[u].idx <= tope.idx:
            elegidas.add(u)
            pendientes.append(u)
            u = nodos[u].padre

    por_mid: dict[str, list[str]] = {}
    por_resultado: dict[str, list[str]] = {}
    for u, n in nodos.items():
        if n.idx > tope.idx:
            continue
        if n.mid:
            por_mid.setdefault(n.mid, []).append(u)
        for t in n.resultados:
            por_resultado.setdefault(t, []).append(u)

    sumar(corte)
    while pendientes:
        n = nodos[pendientes.pop()]
        for u in por_mid.get(n.mid, ()) if n.mid else ():
            sumar(u)
        for t in n.usos:
            for u in por_resultado.get(t, ()):
                sumar(u)

    # Solo es inválido si el corte separa una herramienta de un resultado que viene después;
    # una herramienta que ya quedó sin resultado en la original se copia tal cual.
    despues = {t for n in nodos.values() if n.idx > tope.idx for t in n.resultados}
    usos = {t for u in elegidas if u != corte for t in nodos[u].usos}
    resueltos = {t for u in elegidas for t in nodos[u].resultados}
    if (usos - resueltos) & despues:
        raise CorteInvalido(corte)
    return Plan(tope.idx, {nodos[u].idx for u in elegidas}, metas)


def _sin_herramientas(fila: dict) -> dict:
    msg = fila.get("message")
    content = msg.get("content") if isinstance(msg, dict) else None
    if fila.get("type") != "assistant" or not isinstance(content, list):
        return fila
    limpio = [b for b in content if not (isinstance(b, dict) and b.get("type") == "tool_use")]
    if len(limpio) == len(content) or not limpio:
        return fila
    return {**fila, "message": {**msg, "content": limpio}}


def _salida(lineas: Callable[[], Iterable], plan: Plan, nuevo: str) -> Iterable[str]:
    for idx, raw in enumerate(lineas()):
        if idx not in plan.elegidas and idx not in plan.metas:
            continue
        fila = _parsear(_bytes(raw))
        if fila is None:
            continue
        if idx == plan.corte_idx:
            fila = _sin_herramientas(fila)
        for clave in ("sessionId", "session_id"):
            if clave in fila:
                fila[clave] = nuevo
        yield json.dumps(fila, ensure_ascii=False, separators=(",", ":"))


def recortar(lineas, corte: str, nuevo: str) -> list[str]:
    lista = list(lineas)
    plan = planear(lambda: lista, corte)
    return list(_salida(lambda: lista, plan, nuevo))


def _leer(origen: Path) -> Callable[[], Iterable[bytes]]:
    def gen():
        with open(origen, "rb") as f:
            yield from f
    return gen


def preparar(origen: Path, corte: str) -> Plan:
    """Primera pasada: valida el corte sin escribir nada (CorteInexistente / CorteInvalido)."""
    return planear(_leer(origen), corte)


def escribir(origen: Path, plan: Plan) -> str:
    """Segunda pasada: escribe la copia junto al original (0600, O_EXCL) y devuelve su session id."""
    nuevo = _nuevo_sid()
    destino = origen.parent / f"{nuevo}.jsonl"
    fd = os.open(destino, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            for linea in _salida(_leer(origen), plan, nuevo):
                f.write(linea + "\n")
    except BaseException:
        destino.unlink(missing_ok=True)
        raise
    return nuevo


def escribir_copia(origen: Path, corte: str) -> str:
    return escribir(origen, preparar(origen, corte))
