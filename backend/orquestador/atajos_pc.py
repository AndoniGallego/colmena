"""Cambio de los atajos de la app de Windows desde Ajustes: el servidor le pasa el pedido a la PC y guarda su último informe."""
from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
import re
import secrets
from collections.abc import Callable
from pathlib import Path
from typing import Optional

log = logging.getLogger(__name__)

ACCIONES = ("notas", "notch", "colmena", "guia")
ATAJO_RE = re.compile(
    r"^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Space|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$")
CODIGOS_PC = frozenset({"ok", "ocupado", "duplicado", "invalido", "fallo_pc"})
VENCE_S = 8.0


class AtajosPcError(Exception):
    def __init__(self, codigo: str):
        self.codigo = codigo
        super().__init__(codigo)


def _atajo_ok(v: object) -> bool:
    return isinstance(v, str) and ATAJO_RE.fullmatch(v) is not None


def validar_informe(atajos: object) -> list[dict]:
    """Las 4 filas, en el orden de ACCIONES, con la forma exacta; si no, ValueError."""
    if not isinstance(atajos, list) or len(atajos) != len(ACCIONES):
        raise ValueError("el informe tiene que tener una fila por acción")
    filas = []
    for accion, fila in zip(ACCIONES, atajos):
        if (not isinstance(fila, dict) or set(fila) != {"accion", "atajo", "defecto", "ocupado"}
                or fila["accion"] != accion or not _atajo_ok(fila["atajo"]) or not _atajo_ok(fila["defecto"])
                or not isinstance(fila["ocupado"], bool)):
            raise ValueError("fila de informe inválida")
        filas.append({k: fila[k] for k in ("accion", "atajo", "defecto", "ocupado")})
    return filas


def validar_resultado(resultado: object) -> dict:
    if not isinstance(resultado, dict) or not {"codigo", "atajos"} <= set(resultado) <= {"codigo", "atajos", "activo", "otra"}:
        raise ValueError("resultado inválido")
    if resultado["codigo"] not in CODIGOS_PC:
        raise ValueError("código desconocido")
    if "activo" in resultado and not _atajo_ok(resultado["activo"]):
        raise ValueError("atajo activo inválido")
    if "otra" in resultado and resultado["otra"] not in ACCIONES:
        raise ValueError("acción inválida")
    datos = {k: resultado[k] for k in ("codigo", "activo", "otra") if k in resultado}
    datos["atajos"] = validar_informe(resultado["atajos"])
    return datos


class _Pedido:
    def __init__(self, pid: str, token: str, device: str, fut: asyncio.Future):
        self.pid, self.token, self.device, self.fut = pid, token, device, fut
        self.usado = False


class AtajosPcStore:
    """Un pedido a la vez. El informe (las 4 combinaciones) sobrevive a reinicios y a la caída de la PC."""

    def __init__(self, ofrecer: Callable[[object, tuple], None], emitir: Callable[[str, dict], None],
                 ruta: Optional[Path], token: Callable[[], str] = lambda: secrets.token_urlsafe(24)):
        self._ofrecer = ofrecer
        self._emitir = emitir
        self._ruta = Path(ruta) if ruta is not None else None
        self._token = token
        self._pcs: list[tuple[str, object]] = []
        self._pend: Optional[_Pedido] = None
        self._vencido: Optional[_Pedido] = None  # el último que venció: su respuesta tardía todavía sirve
        self._informe: Optional[list[dict]] = self._leer()

    def _leer(self) -> Optional[list[dict]]:
        if self._ruta is None:
            return None
        try:
            return validar_informe(json.loads(self._ruta.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return None

    def _guardar(self) -> None:
        if self._ruta is None:
            return
        try:
            tmp = self._ruta.with_name(self._ruta.name + ".tmp")
            tmp.write_text(json.dumps(self._informe), encoding="utf-8")
            os.replace(tmp, self._ruta)
        except OSError:
            log.exception("atajos_pc: no pude guardar el informe")

    def estado(self) -> dict:
        return {"conectada": bool(self._pcs), "atajos": self._informe}

    def _avisar(self) -> None:
        try:
            self._emitir("atajos_pc", self.estado())
        except Exception:
            log.exception("atajos_pc: no pude avisar el estado")

    def pc_conectada(self, device: str, cola: object) -> None:
        if (device, cola) in self._pcs:
            return
        self._pcs.append((device, cola))
        if len(self._pcs) == 1:
            self._avisar()

    def pc_desconectada(self, device: str, cola: object) -> None:
        if (device, cola) not in self._pcs:
            return
        self._pcs = [p for p in self._pcs if p != (device, cola)]
        p = self._pend
        if p and p.device == device and not any(d == device for d, _ in self._pcs) and not p.fut.done():
            p.fut.set_exception(AtajosPcError("sin_pc"))
        if not self._pcs:
            self._avisar()

    def pc_objetivo(self) -> Optional[str]:
        return self._pcs[-1][0] if self._pcs else None

    def informar(self, device: str, atajos: object) -> bool:
        if device != self.pc_objetivo():
            return False
        self._informe = validar_informe(atajos)
        self._guardar()
        self._avisar()
        return True

    async def cambiar(self, accion: str, atajo: str) -> dict:
        if accion not in ACCIONES or not _atajo_ok(atajo):
            raise ValueError("pedido inválido")
        device = self.pc_objetivo()
        if device is None:
            raise AtajosPcError("sin_pc")
        if self._pend is not None:
            raise AtajosPcError("en_curso")
        pid, token = secrets.token_urlsafe(12), self._token()
        p = _Pedido(pid, token, device, asyncio.get_running_loop().create_future())
        self._pend = p
        self._ofrecer(self._pcs[-1][1], ("atajos_pc_pedido", {"id": pid, "token": token, "accion": accion,
                                                              "atajo": atajo}))
        try:
            return await asyncio.wait_for(p.fut, VENCE_S)
        except asyncio.TimeoutError:
            self._vencido = p
            raise AtajosPcError("vencido") from None
        finally:
            if self._pend is p:
                self._pend = None

    def _resolver_tardio(self, pid: str, device: str, token: str, resultado: object) -> bool:
        p = self._vencido
        if (p is None or p.pid != pid or p.usado or p.device != device
                or not isinstance(token, str) or not hmac.compare_digest(p.token.encode(), token.encode())):
            return False
        p.usado = True
        self._vencido = None
        try:
            self._informe = validar_resultado(resultado)["atajos"]
        except ValueError:
            log.info("atajos_pc: respuesta tardía inválida de la PC")
            return True
        self._guardar()
        self._avisar()
        return True

    def resolver(self, pid: str, device: str, token: str, resultado: object) -> bool:
        p = self._pend
        if p is None or p.pid != pid:
            return self._resolver_tardio(pid, device, token, resultado)
        if (p is None or p.pid != pid or p.usado or p.fut.done() or p.device != device
                or not isinstance(token, str) or not hmac.compare_digest(p.token.encode(), token.encode())):
            return False
        p.usado = True
        try:
            datos = validar_resultado(resultado)
        except ValueError as e:
            log.info("atajos_pc: resultado inválido de la PC: %s", e)
            p.fut.set_result({"codigo": "fallo_pc"})
            return True
        self._informe = datos.pop("atajos")
        self._guardar()
        self._avisar()
        p.fut.set_result(datos)
        return True
