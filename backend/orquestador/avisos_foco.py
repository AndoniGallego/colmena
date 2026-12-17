"""Modo foco: mientras está prendido, los «terminó» no suenan; se juntan y salen en un resumen al salir."""
import datetime as dt
import json
import logging
import re
import time
from pathlib import Path
from typing import Callable, Optional

from .almacen import leer_json, private_write

log = logging.getLogger(__name__)
MAX_RETENIDOS = 200
HORA_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


def hasta_desde_hora(hora: str, ahora: float, tz_min: Optional[int] = None) -> float:
    """La próxima vez que el reloj marca `hora` (HH:MM), en segundos epoch. `tz_min`: minutos de la zona del
    navegador respecto de UTC (UTC-3 = -180); sin ella, la zona del servidor."""
    m = HORA_RE.match(hora or "")
    if not m:
        raise ValueError("hora inválida")
    zona = dt.timezone(dt.timedelta(minutes=tz_min)) if tz_min is not None else None
    base = dt.datetime.fromtimestamp(ahora, zona)
    cand = base.replace(hour=int(m.group(1)), minute=int(m.group(2)), second=0, microsecond=0)
    if cand.timestamp() <= ahora:
        cand += dt.timedelta(days=1)
    return cand.timestamp()


class FocoStore:
    def __init__(self, directory: Path, wall: Callable[[], float] = time.time):
        self.path = directory / "avisos_foco.json"
        self.wall = wall
        self.activo = False
        self.hasta: Optional[int] = None
        self.retenidos: list = []
        self.resumen: Optional[dict] = None
        try:
            data = leer_json(self.path, dict, tragar_oserror=True)
        except OSError:
            data = None
        if data:
            self.activo = data.get("activo") is True
            hasta = data.get("hasta")
            self.hasta = int(hasta) if isinstance(hasta, (int, float)) and not isinstance(hasta, bool) else None
            self.retenidos = [r for r in data.get("retenidos") or [] if isinstance(r, dict)
                              and isinstance(r.get("name"), str)][-MAX_RETENIDOS:]
            res = data.get("resumen")
            if isinstance(res, dict) and isinstance(res.get("n"), int) and isinstance(res.get("nombres"), list):
                self.resumen = {"n": res["n"], "nombres": [x[:80] for x in res["nombres"] if isinstance(x, str)][:50]}

    def _save(self) -> None:
        try:
            private_write(self.path, json.dumps({"activo": self.activo, "hasta": self.hasta,
                                                 "retenidos": self.retenidos, "resumen": self.resumen},
                                                ensure_ascii=False))
        except OSError as exc:
            log.warning("no pude guardar el modo foco: %s", type(exc).__name__)

    def estado(self) -> dict:
        return {"activo": self.activo, "hasta": self.hasta if self.activo else None,
                "retenidos": len(self.retenidos), "resumen": self.resumen}

    def guardar_resumen(self, resumen: dict) -> None:
        self.resumen = resumen
        self._save()

    def descartar_resumen(self) -> None:
        if self.resumen is not None:
            self.resumen = None
            self._save()

    def poner(self, activo: bool, hasta: Optional[float] = None) -> None:
        self.activo = bool(activo)
        if activo:
            self.resumen = None
        self.hasta = int(hasta) if activo and hasta else None
        self._save()

    def retener(self, evento: dict) -> None:
        self.retenidos = (self.retenidos + [{"session_id": str(evento.get("session_id") or "")[:80],
                                             "name": str(evento.get("name") or "")[:80]}])[-MAX_RETENIDOS:]
        self._save()

    def vencido(self) -> bool:
        return self.activo and self.hasta is not None and self.wall() >= self.hasta

    def salir(self) -> list:
        """Apaga el foco y devuelve lo retenido (una vez)."""
        retenidos, self.retenidos = self.retenidos, []
        self.activo = False
        self.hasta = None
        self._save()
        return retenidos
