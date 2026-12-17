"""Traduce lo que devuelve el snapshot de terminales (formato que dejó Herdr) al tablero propio."""
import json
import logging
import os

from .ids import es_guardian
from .modelo import (
    ESTADOS_HERDR,
    Espacio,
    InfoProceso,
    Linea,
    ProcesoPrimerPlano,
    Sesion,
    Tablero,
)

log = logging.getLogger(__name__)

VARIABLES_PROPIAS = ("HERDR_ENV", "HERDR_PANE_ID", "HERDR_TAB_ID", "HERDR_WORKSPACE_ID")


def sesion_propia() -> str | None:
    return os.environ.get("HERDR_PANE_ID")


def _programa(agente: str | None) -> str:
    if not agente:
        return "shell"
    if agente == "claude":
        return "claude"
    return "otro"


def _estado(crudo: str | None) -> str:
    if crudo in ESTADOS_HERDR:
        return crudo
    return "idle"


def _sesion_de_pane(pane: dict, agent_ids: set[str]) -> Sesion:
    agente = pane.get("agent")
    es_agente = bool(agente) or pane["pane_id"] in agent_ids
    session = pane.get("agent_session") or {}
    crudo = pane.get("agent_status")
    titulo = pane.get("terminal_title_stripped") or pane.get("terminal_title") or ""
    return Sesion(
        id=pane["pane_id"],
        linea_id=pane["tab_id"],
        espacio_id=pane["workspace_id"],
        programa=_programa(agente),
        estado=_estado(crudo),
        estado_fuente="herdr",
        claude_session_id=session.get("value") if session.get("kind") == "id" else None,
        cwd=pane.get("cwd") or "",
        cwd_primer_plano=pane.get("foreground_cwd"),
        titulo=titulo,
        revision=pane.get("revision"),
        backend="herdr",
        agente=agente,
        es_agente=es_agente,
        nombre_agente=pane.get("name"),
        estado_crudo=crudo,
        claude_session_tipo=session.get("kind"),
        seq=pane.get("state_change_seq"),
        terminal_id=pane.get("terminal_id"),
        titulo_crudo=pane.get("terminal_title"),
    )


def _fusionar_panes(snap: dict) -> tuple[list[dict], set[str]]:
    merged: dict[str, dict] = {}
    orden: list[str] = []
    for src in ("panes", "agents"):
        for pane in snap.get(src, []):
            pid = pane.get("pane_id")
            if not pid:
                continue
            if pid not in merged:
                orden.append(pid)
            merged[pid] = {**merged.get(pid, {}), **pane}
    agent_ids = {a.get("pane_id") for a in snap.get("agents", []) if a.get("pane_id")}
    return [merged[p] for p in orden], agent_ids


def tablero_de_snapshot(snap: dict, revision: int = 0, *, log_conflictos: bool = True) -> Tablero:
    conflictos: list[str] = []

    def conflicto(valor: str | None) -> bool:
        if valor and es_guardian(valor):
            conflictos.append(valor)
            if log_conflictos:
                log.warning("id con forma de guardián en snapshot de Herdr: %s", valor)
            return True
        return False

    panes, agent_ids = _fusionar_panes(snap)
    sesiones: list[Sesion] = []
    por_tab: dict[str, list[str]] = {}
    for pane in panes:
        if not pane.get("tab_id") or not pane.get("workspace_id"):
            log.warning("pane sin tab_id o workspace_id en snapshot de Herdr: %s", pane.get("pane_id"))
            continue
        if conflicto(pane.get("pane_id")) or conflicto(pane.get("tab_id")) or conflicto(pane.get("workspace_id")):
            continue
        ses = _sesion_de_pane(pane, agent_ids)
        sesiones.append(ses)
        por_tab.setdefault(ses.linea_id, []).append(ses.id)

    lineas: list[Linea] = []
    for tab in snap.get("tabs", []):
        tid = tab.get("tab_id")
        if not tid or conflicto(tid) or conflicto(tab.get("workspace_id")):
            continue
        lineas.append(Linea(
            id=tid,
            espacio_id=tab["workspace_id"],
            nombre=tab.get("label") or "",
            sesiones=tuple(por_tab.get(tid, ())),
            declaradas=tab.get("pane_count"),
        ))

    por_ws: dict[str, list[str]] = {}
    for lin in lineas:
        por_ws.setdefault(lin.espacio_id, []).append(lin.id)

    espacios: list[Espacio] = []
    for ws in snap.get("workspaces", []):
        wid = ws.get("workspace_id")
        if not wid or conflicto(wid):
            continue
        espacios.append(Espacio(
            id=wid,
            nombre=ws.get("label") or "",
            lineas=tuple(por_ws.get(wid, ())),
            numero=ws.get("number"),
            estado_crudo=ws.get("agent_status"),
            declaradas=ws.get("pane_count"),
        ))

    foco = snap.get("focused_tab_id")
    if foco and es_guardian(foco):
        foco = None

    return Tablero(
        espacios=tuple(espacios),
        lineas=tuple(lineas),
        sesiones=tuple(sesiones),
        revision=revision,
        linea_enfocada=foco,
        conflictos=tuple(sorted(set(conflictos))),
    )


def _es_claude(nombre: str) -> bool:
    return os.path.basename(nombre).casefold() == "claude"


def info_de_process_json(raw: str) -> InfoProceso:
    vacio = InfoProceso(None, None, None, False, ())
    try:
        info = json.loads(raw)["result"]["process_info"]
    except (ValueError, KeyError, TypeError, AttributeError):
        return vacio
    if not isinstance(info, dict):
        return vacio
    crudos = info.get("foreground_processes") or []
    if not isinstance(crudos, list) or not crudos:
        return InfoProceso(None, None, None, False, (), info.get("foreground_process_group_id"), info.get("shell_pid"))
    procesos: list[ProcesoPrimerPlano] = []
    es_claude = False
    for proc in crudos:
        if not isinstance(proc, dict):
            continue
        argv = proc.get("argv")
        argv_t = tuple(argv) if isinstance(argv, list) else ()
        nombre = str(proc.get("name") or "")
        if _es_claude(nombre) or any(_es_claude(str(a)) for a in argv_t[:3]):
            es_claude = True
        procesos.append(ProcesoPrimerPlano(proc.get("pid"), nombre, argv_t, proc.get("cwd")))
    if not procesos:
        return InfoProceso(None, None, None, False, (), info.get("foreground_process_group_id"), info.get("shell_pid"))
    grupo = info.get("foreground_process_group_id")
    lider = next((p for p in procesos if grupo is not None and p.pid == grupo), procesos[0])
    comando = os.path.basename(lider.nombre) if lider.nombre else None
    if not comando and lider.argv:
        comando = os.path.basename(str(lider.argv[0]).lstrip("-"))
    return InfoProceso(
        lider.pid, comando, lider.cwd, es_claude, tuple(procesos), grupo, info.get("shell_pid"),
    )
