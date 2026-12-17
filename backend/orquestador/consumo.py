"""Consumo de Colmena: lo que mide la app de Windows (eventos `consumo` de la telemetría) y el propio back (/proc)."""
import asyncio
import logging
import os
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, Optional

from fastapi import APIRouter

from .telemetria import Telemetria
from .telemetria_resumen import leer_eventos, mediana

log = logging.getLogger(__name__)

DIAS = 30
MIN_MUESTRAS = 6
FACTOR_NUM, FACTOR_DEN = 3, 2  # 1,5 veces
METRICAS = ("ram_mb", "cpu_pm")
# Salto mínimo en valor absoluto: 160 -> 250 MB o 1 -> 4 por mil superan 1,5 veces pero son ruido.
SALTO_MINIMO = {"ram_mb": 150, "cpu_pm": 30}
# Tras un arranque la memoria sube sola: no se compara hasta pasar estas ventanas (media hora).
VENTANAS_CALENTAMIENTO = 3
VENTANA = 10  # muestras: una por minuto, se reporta cada diez
INTERVALO_S = 60


def agregar_muestra(ventana: list, muestra: dict, tam: int = VENTANA) -> list:
    return [*ventana, muestra][-tam:]


def resumir_ventana(ventana: list) -> Optional[dict]:
    if not ventana:
        return None
    cpu = [m["cpu_pm"] for m in ventana]
    ram = [m["ram_mb"] for m in ventana]
    return {"muestras": len(ventana), "cpu_pm_mediana": round(mediana(cpu)), "cpu_pm_max": max(cpu),
            "ram_mb_mediana": round(mediana(ram)), "ram_mb_max": max(ram)}


def debe_reportar(desde_reporte: int, cada: int = VENTANA) -> bool:
    return desde_reporte >= cada


def regresion_ventana(anterior: Optional[dict], actual: dict) -> Optional[dict]:
    """La mediana de la ventana nueva supera 1,5 veces la de la anterior."""
    if not anterior:
        return None
    for m in METRICAS:
        antes, ahora = anterior.get(f"{m}_mediana", 0), actual.get(f"{m}_mediana", 0)
        if antes > 0 and ahora * FACTOR_DEN > antes * FACTOR_NUM and ahora - antes >= SALTO_MINIMO[m]:
            return {"metrica": m, "antes": antes, "ahora": ahora}
    return None


def parse_ticks(texto: str) -> Optional[int]:
    """utime + stime de /proc/<pid>/stat. El nombre va entre paréntesis y puede traer espacios."""
    resto = texto.rpartition(")")[2].split()
    try:
        return int(resto[11]) + int(resto[12])
    except (IndexError, ValueError):
        return None


def parse_ram_mb(texto: str, tam_pagina: int) -> Optional[int]:
    campos = texto.split()
    try:
        return int(campos[1]) * tam_pagina // (1024 * 1024)
    except (IndexError, ValueError):
        return None


def cpu_pm_proc(ticks: int, segundos: float, hz: int, nucleos: int) -> int:
    """Por mil del total de CPU de la máquina."""
    if segundos <= 0 or hz <= 0 or nucleos <= 0:
        return 0
    return round(ticks / hz / segundos / nucleos * 1000)


def version_clave(v: str) -> tuple:
    return tuple(int(p) if p.isdigit() else 0 for p in v.replace("-", ".").split("."))


class MedidorBack:
    """CPU entre dos consultas (la primera usa todo lo vivido del proceso) y RAM actual."""

    def __init__(self, pid: str = "self", reloj: Callable[[], float] = time.monotonic):
        self._pid = pid
        self._reloj = reloj
        self._previo: Optional[tuple] = None
        self._lock = threading.Lock()
        self._inicio = reloj()

    def medir(self) -> Optional[dict]:
        try:
            base = Path("/proc") / self._pid
            ticks = parse_ticks((base / "stat").read_text())
            ram = parse_ram_mb((base / "statm").read_text(), os.sysconf("SC_PAGE_SIZE"))
            hz = os.sysconf("SC_CLK_TCK")
        except (OSError, ValueError):
            return None
        if ticks is None or ram is None:
            return None
        ahora = self._reloj()
        with self._lock:
            antes_t, antes_r = self._previo or (0, self._inicio)
            self._previo = (ticks, ahora)
        return {"cpu_pm": cpu_pm_proc(ticks - antes_t, ahora - antes_r, hz, os.cpu_count() or 1), "ram_mb": ram}


class VigilanteBack:
    """Una muestra por minuto del propio back; cada diez deja una línea en el registro con mediana y máximo."""

    def __init__(self, medidor: MedidorBack, wall: Callable[[], datetime] = lambda: datetime.now().astimezone()):
        self._medidor = medidor
        self._wall = wall
        self.ventana: list = []
        self.ultimo: Optional[dict] = None
        self._desde_reporte = 0
        self._ventanas = 0

    def tomar_muestra(self) -> None:
        m = self._medidor.medir()
        if not m:
            return
        self.ventana = agregar_muestra(self.ventana, m)
        self._desde_reporte += 1
        if not debe_reportar(self._desde_reporte):
            return
        self._desde_reporte = 0
        r = resumir_ventana(self.ventana)
        r["ts"] = self._wall().isoformat(timespec="seconds")
        self._ventanas += 1
        g = regresion_ventana(self.ultimo, r) if self._ventanas > VENTANAS_CALENTAMIENTO else None
        self.ultimo = r
        log.info("Consumo del back, últimos %d min: CPU mediana %d y máx %d por mil, memoria mediana %d y máx %d MB",
                 r["muestras"], r["cpu_pm_mediana"], r["cpu_pm_max"], r["ram_mb_mediana"], r["ram_mb_max"])
        if g:
            log.warning("El back usa más de 1,5 veces que en la ventana anterior (%s: %s contra %s)",
                        g["metrica"], g["ahora"], g["antes"])

    async def bucle(self, dormir=asyncio.sleep) -> None:
        self._medidor.medir()  # la primera lectura promedia toda la vida del proceso: se descarta
        while True:
            await dormir(INTERVALO_S)
            self.tomar_muestra()


def _regresion(versiones: list) -> Optional[dict]:
    if len(versiones) < 2:
        return None
    anterior, nueva = versiones[-2], versiones[-1]
    if nueva["muestras"] < MIN_MUESTRAS or anterior["muestras"] < MIN_MUESTRAS:
        return None
    for m in METRICAS:
        if anterior[m] > 0 and nueva[m] * FACTOR_DEN > anterior[m] * FACTOR_NUM:
            return {"version": nueva["version"], "anterior": anterior["version"], "metrica": m,
                    "antes": anterior[m], "ahora": nueva[m]}
    return None


def resumen_consumo(directorio: Path, ahora: datetime, back: Optional[dict]) -> dict:
    eventos = [e for e in leer_eventos(directorio, ahora - timedelta(days=DIAS), ahora)
               if e.get("ev") == "consumo" and e.get("fuente") == "windows"]
    eventos.sort(key=lambda e: e.get("ts", ""))
    por_version: dict = {}
    for e in eventos:
        v = e.get("version")
        if isinstance(v, str):
            por_version.setdefault(v, []).append(e)
    versiones = []
    for v in sorted(por_version, key=version_clave):
        evs = por_version[v]
        versiones.append({"version": v, "muestras": len(evs),
                          **{m: round(mediana([e.get(m, 0) for e in evs]) or 0) for m in METRICAS}})
    ultimo = eventos[-1] if eventos else None
    app = None
    if ultimo:
        app = {k: ultimo.get(k) for k in ("ts", "version", "cpu_pm", "ram_mb", "webview_mb", "procesos")}
    return {"app": app, "back": back, "versiones": versiones, "regresion": _regresion(versiones)}


def build_router(telemetria: Telemetria, medidor: Optional[MedidorBack] = None,
                 wall: Callable[[], datetime] = lambda: datetime.now().astimezone(),
                 vigilante: Optional[VigilanteBack] = None) -> APIRouter:
    router = APIRouter()
    medidor = medidor or MedidorBack()
    avisadas: set = set()

    @router.get("/sistema/consumo")
    def get_consumo() -> dict:
        back = medidor.medir()
        if back is not None and vigilante and vigilante.ultimo:
            back = {**back, "ventana": vigilante.ultimo}
        r = resumen_consumo(telemetria.directorio, wall(), back)
        g = r["regresion"]
        if g and (g["version"], g["metrica"]) not in avisadas:
            avisadas.add((g["version"], g["metrica"]))
            log.warning("La versión %s de la app usa más de 1,5 veces que la %s (%s: %s contra %s)",
                        g["version"], g["anterior"], g["metrica"], g["ahora"], g["antes"])
        return r

    return router
