"""Piezas compartidas por los sockets de `orquestador <cmd>` (hoy el Navegador): servidor de líneas JSON y textos."""
from __future__ import annotations

import asyncio
import json
import logging
import re
import socket
import unicodedata
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Optional

from .ganchos.canal import JSON_KW, abrir_servidor_unix, mismo_uid

log = logging.getLogger(__name__)

NOMBRE_SESION_MAX = 60
SESION_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,80}$")
MAX_LINEA_CLI = 8 * 1024


def _error(codigo: str, mensaje: Optional[str] = None) -> dict:
    return {"ok": False, "error": codigo, "mensaje": mensaje or codigo}


def _con_control(t: str) -> bool:
    return any(unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp") for c in t)


def _texto_pc(v: object, maximo: int, vacio: bool = False) -> str:
    if not isinstance(v, str):
        raise ValueError("texto inválido en la respuesta de la PC")
    t = " ".join("".join(" " if _con_control(c) else c for c in v).split())[:maximo].strip()
    if not t and not vacio:
        raise ValueError("texto vacío en la respuesta de la PC")
    return t


def _limpio(t: object) -> str:
    texto = "".join(" " if _con_control(c) else c for c in str(t or ""))
    return " ".join(texto.split())[:NOMBRE_SESION_MAX].strip()


def _respaldo(sesion: str) -> str:
    return sesion[:NOMBRE_SESION_MAX]


def nombre_sesion(board: Optional[dict], sesion: str) -> str:
    for ws in (board or {}).get("workspaces", []):
        for tab in ws.get("tabs", []):
            for agent in tab.get("agents", []):
                if agent.get("pane_id") == sesion:
                    return _limpio(agent.get("title")) or _respaldo(sesion)
    return _respaldo(sesion)


class ServidorCanal:
    def __init__(self, manejar: Callable[[dict], Awaitable[dict]], verificar=mismo_uid) -> None:
        self._manejar = manejar
        self._verificar = verificar
        self._server: Optional[asyncio.Server] = None
        self._tareas: set[asyncio.Task] = set()

    async def _cerrar_writer(self, writer: asyncio.StreamWriter) -> None:
        if not writer.is_closing():
            writer.close()
        try:
            await writer.wait_closed()
        except (OSError, asyncio.CancelledError):
            pass

    async def atender(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        tarea = asyncio.current_task()
        if tarea is not None:
            self._tareas.add(tarea)
        try:
            try:
                ok = self._verificar(writer)
            except Exception:
                ok = False
            if not ok:
                return
            resp = await self._leer_y_manejar(reader, writer)
            if resp is not None:
                try:
                    writer.write((json.dumps(resp, **JSON_KW) + "\n").encode())
                    await writer.drain()
                except (OSError, ConnectionError):
                    pass
        except asyncio.CancelledError:
            pass
        except Exception:
            log.exception("error en el socket del canal")
        finally:
            await self._cerrar_writer(writer)
            if tarea is not None:
                self._tareas.discard(tarea)

    async def _leer_y_manejar(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> Optional[dict]:
        try:
            linea = await reader.readline()
        except (asyncio.LimitOverrunError, ValueError):
            return _error("invalido", "Pedido demasiado largo.")
        if not linea:
            return None
        if len(linea) > MAX_LINEA_CLI or not linea.endswith(b"\n"):
            return _error("invalido", "Pedido demasiado largo o cortado.")
        try:
            msg = json.loads(linea)
        except ValueError:
            return _error("invalido", "El pedido no es JSON.")
        if not isinstance(msg, dict):
            return _error("invalido", "El pedido tiene que ser un objeto.")
        trabajo = asyncio.ensure_future(self._manejar(msg))
        eof = asyncio.ensure_future(self._hasta_eof(reader))
        try:
            await asyncio.wait({trabajo, eof}, return_when=asyncio.FIRST_COMPLETED)
            if not trabajo.done():
                trabajo.cancel()
                await asyncio.gather(trabajo, return_exceptions=True)
                return None
            try:
                return trabajo.result()
            except Exception:
                log.exception("error manejando un pedido del canal")
                return _error("fallo_pc")
        finally:
            eof.cancel()
            if not trabajo.done():
                trabajo.cancel()

    async def _hasta_eof(self, reader: asyncio.StreamReader) -> None:
        try:
            while await reader.read(65536):
                pass
        except (OSError, ConnectionError):
            pass

    async def abrir(self, ruta: Path) -> None:
        self._server = await abrir_servidor_unix(ruta, self.atender, MAX_LINEA_CLI + 1)

    async def cerrar(self) -> None:
        server, self._server = self._server, None
        if server is not None:
            server.close()
        actual = asyncio.current_task()
        tareas = [t for t in self._tareas if t is not actual]
        for t in tareas:
            t.cancel()
        if tareas:
            await asyncio.gather(*tareas, return_exceptions=True)
        if server is not None:
            try:
                await asyncio.wait_for(server.wait_closed(), 2)
            except asyncio.TimeoutError:
                log.warning("timeout esperando el cierre del socket del canal")


def hablar(ruta, pedido: dict, timeout: float) -> tuple[Optional[dict], Optional[str]]:
    """Devuelve (respuesta, falla) con falla en 'offline' o 'vencido'."""
    if not ruta or not ruta.exists():
        return None, "offline"
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.settimeout(timeout)
        sock.connect(str(ruta))
        sock.sendall(json.dumps(pedido, ensure_ascii=False, separators=(",", ":")).encode() + b"\n")
        buf = b""
        while b"\n" not in buf and len(buf) < 4 * 1024 * 1024:
            chunk = sock.recv(65536)
            if not chunk:
                break
            buf += chunk
        if not buf:
            return None, "offline"
        return json.loads(buf.split(b"\n", 1)[0].decode()), None
    except socket.timeout:
        return None, "vencido"
    except (OSError, ValueError):
        return None, "offline"
    finally:
        sock.close()
