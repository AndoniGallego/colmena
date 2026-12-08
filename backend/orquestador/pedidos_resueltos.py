"""Registro persistido de los pedidos que Ando ya decidió (lanzada / rechazada): seguimiento que sobrevive a recargar
y se ve en todos los dispositivos. Chico a propósito: últimos MAX_RESUELTOS y como mucho VIDA_S."""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path
from typing import Callable, Optional

from .almacen import leer_json, private_write

log = logging.getLogger(__name__)

ARCHIVO = "pedidos_resueltos.json"
MAX_RESUELTOS = 50
VIDA_S = 7 * 24 * 3600
ESTADOS = {"abierto": "lanzada", "rechazado": "rechazada"}
# Solo los pedidos que lanzan una sesión o pestaña (sin acción = abrir pestañas, o una tarea).
ACCIONES = (None, "", "abrir", "tarea")



def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _valido(i) -> bool:
    if not isinstance(i, dict) or not isinstance(i.get("id"), str) or not i["id"]:
        return False
    if i.get("estado") not in ESTADOS.values() or not _num(i.get("ts")):
        return False
    origen = i.get("origen")
    if not isinstance(origen, dict) or not all(isinstance(origen.get(k), str) for k in ("session_id", "pane_id")):
        return False
    return all(isinstance(i.get(k, ""), str) for k in ("titulo", "accion", "pane_id")) \
        and isinstance(i.get("sin_pegar", False), bool)


class PedidosResueltos:
    def __init__(self, directorio: Path, wall: Callable[[], float] = time.time) -> None:
        self.path = Path(directorio) / ARCHIVO
        self.wall = wall
        self._listeners: list[Callable[[str, str], None]] = []
        datos = leer_json(self.path, dict, tragar_oserror=True) or {}
        items = datos.get("items")
        self._items: list[dict] = [i for i in items if _valido(i)] if isinstance(items, list) else []
        self._podar()

    def on_change(self, fn: Callable[[str, str], None]) -> None:
        self._listeners.append(fn)

    def _podar(self) -> None:
        limite = self.wall() - VIDA_S
        vivos = [i for i in self._items if i.get("ts", 0) > limite]
        self._items = sorted(vivos, key=lambda i: i.get("ts", 0), reverse=True)[:MAX_RESUELTOS]

    def listar(self) -> list[dict]:
        self._podar()
        return [dict(i) for i in self._items]

    def _guardar(self, pid: str, estado: str) -> None:
        try:
            private_write(self.path, json.dumps({"v": 1, "items": self._items}, ensure_ascii=False))
        except OSError as exc:
            log.warning("no pude guardar los pedidos resueltos: %s", type(exc).__name__)
        for fn in self._listeners:
            try:
                fn(pid, estado)
            except Exception as exc:
                log.warning("listener de pedidos resueltos falló: %s", type(exc).__name__)

    def al_final(self, item: Optional[dict], origen: dict, estado: str, _motivo: Optional[str] = None) -> None:
        if item is None or estado not in ESTADOS or item.get("accion") not in ACCIONES:
            return
        titulo = str(item.get("nombre") or item.get("tarjeta") or item.get("carpeta") or "")[:200]
        reg = {
            "id": item["id"], "accion": item.get("accion") or "abrir", "titulo": titulo, "estado": ESTADOS[estado],
            "origen": {"session_id": str(origen.get("session_id") or ""), "pane_id": str(origen.get("pane_id") or "")},
            "ts": self.wall(),
        }
        self._items = [i for i in self._items if i["id"] != item["id"]]
        self._items.insert(0, reg)
        self._podar()
        self._guardar(item["id"], estado)

    def descartar(self, pid: str) -> bool:
        """Ando lo saca de su vista: se borra del servidor para todos los dispositivos."""
        antes = len(self._items)
        self._items = [i for i in self._items if i["id"] != pid]
        if len(self._items) == antes:
            return False
        self._guardar(pid, "descartado")
        return True

    def completar(self, pid: str, *, pane_id: str = "", pegado: bool = True) -> None:
        """La sesión nueva que abrió el pedido y si el mensaje llegó a pegarse (llega después de decidir)."""
        reg = next((i for i in self._items if i["id"] == pid), None)
        if reg is None or (not pane_id and pegado):
            return
        if pane_id:
            reg["pane_id"] = pane_id
        if not pegado:
            reg["sin_pegar"] = True
        self._guardar(pid, "abierto")
