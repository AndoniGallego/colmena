"""Aviso a la sesión de origen cuando una copia aparte tiene commits nuevos.

Se dispara cuando la sesión de la copia termina un turno (evento Stop): nada de polling. El log de commits sale del
repo (es texto ajeno: va marcado como dato) y el aviso llega a la sesión de origen cuando queda quieta."""
import asyncio
import logging
import os
from typing import Callable, Optional

from .estado_sesiones import agentes_del_tablero
from .envio_sesion import bloque_datos
from .estado_sesiones import dueno_de
from .nueva_tarea import PREFIJO_COPIA, _existe, _git
from .nueva_terminal import dentro
from .dominio import TraspasoError

log = logging.getLogger(__name__)

MAX_COMMITS = 10
TOPE_LOG = 1200


def commits_nuevos(entrada: dict) -> tuple:
    """(punta de la rama, líneas `sha asunto` de lo que la copia tiene y la rama de origen todavía no; si esa rama ya
    no existe, lo que la base no tiene). Vacío si no hay commits."""
    repo, rama, base = entrada["repo"], entrada["rama"], entrada["base"]
    if not (_existe(repo, f"refs/heads/{rama}") and _existe(repo, base)):
        return "", []
    desde = base
    origen = entrada.get("origen_rama")
    if origen and _existe(repo, f"refs/heads/{origen}"):
        desde = f"refs/heads/{origen}"
    punta = _git(repo, "rev-parse", f"refs/heads/{rama}").stdout.strip()
    rango = f"{desde}..refs/heads/{rama}"
    total = int(_git(repo, "rev-list", "--count", rango).stdout.strip() or 0)
    res = _git(repo, "log", "--oneline", f"-n{MAX_COMMITS}", "--no-decorate", rango)
    lineas = [l for l in res.stdout.splitlines() if l.strip()]
    if total > len(lineas):
        lineas.append(f"… y {total - len(lineas)} más")
    return punta, lineas


def texto_aviso(entrada: dict, lineas: list) -> str:
    rama, origen = entrada["rama"], entrada.get("origen_rama") or "tu rama"
    log_txt = bloque_datos(f"commits de {rama}", "\n".join(lineas), TOPE_LOG)
    return (f"Colmena: la copia aparte {rama} (nació de {origen}) tiene commits que {origen} todavía no tiene: "
            f"{log_txt} Si querés traerlos, proponele a Ando integrarlos con `git merge {rama}` y esperá su OK; "
            f"después pedile borrar la copia desde Limpieza.")


class AvisosCopia:
    def __init__(self, worktrees: Callable[[], list], tablero: Callable[[], Optional[dict]], encolar: Callable,
                 spawn: Callable, excluir: Callable[[str], bool] = lambda pane: False) -> None:
        self._excluir = excluir
        self._worktrees = worktrees
        self._tablero = tablero
        self._encolar = encolar
        self._spawn = spawn
        self._avisados: dict = {}

    def al_stop(self, msg) -> None:
        board = self._tablero()
        pane = dueno_de(msg.ids, board)
        if not pane or not board or self._excluir(pane):
            return
        cwd = next((a.get("cwd") for ws in board.get("workspaces", []) for t in ws.get("tabs", [])
                    for a in t.get("agents", []) if a.get("pane_id") == pane and a.get("cwd")), None)
        if not cwd:
            return
        real = os.path.realpath(cwd)
        entrada = next((e for e in self._worktrees() if dentro(real, os.path.realpath(e["ruta"]))), None)
        if not entrada or not entrada["rama"].startswith(PREFIJO_COPIA) or not entrada.get("origen_session_id"):
            return
        self._spawn(self._revisar(entrada))

    async def _revisar(self, entrada: dict) -> None:
        try:
            punta, lineas = await asyncio.to_thread(commits_nuevos, entrada)
        except TraspasoError:
            return
        if not lineas or self._avisados.get(entrada["ruta"]) == punta:
            return
        # El aviso va atado a la sesión de origen, no al pane: si el pane ya es de otra sesión no se manda.
        sid = entrada["origen_session_id"]
        if not any(a.get("session_id") == sid for a in agentes_del_tablero(self._tablero() or {})):
            return
        self._avisados[entrada["ruta"]] = punta
        self._encolar({"session_id": sid, "nombre": entrada.get("origen_nombre") or ""},
                      texto_aviso(entrada, lineas))
