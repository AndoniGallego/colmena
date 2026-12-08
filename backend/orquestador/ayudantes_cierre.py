"""Cierre de los espacios de los ayudantes (Guía, Copiloto) para que no se acumulen vacíos."""
import logging
import uuid

from .cierre import CierreBody, PreviewBody
from .dominio import TraspasoError
from .internas import NOMBRES_AYUDANTES
from .terminales import merged_panes

log = logging.getLogger(__name__)


async def _cerrar(cierres, tipo: str, target_id: str, vista: dict, destino: str) -> None:
    await cierres.execute(CierreBody(id=f"cop-cerrar-{uuid.uuid4().hex[:12]}", tipo=tipo, target_id=target_id,
                                     huella=vista["huella"], origen="manual", destino=destino),
                          guardado="saltado", forzar=True)


async def cerrar_pane_ayudante(terminales, cierres, pane_id: str, destino: str) -> None:
    """Cierra la pestaña del ayudante, o el espacio entero si esa pestaña es la única; solo si el pane va solo."""
    snap = await terminales.snapshot(fresh=True)
    pane = merged_panes(snap).get(pane_id) or {}
    tab_id, ws_id = pane.get("tab_id"), pane.get("workspace_id")
    if not tab_id:
        return
    tabs = [t for t in snap.get("tabs", []) if t.get("workspace_id") == ws_id]
    tipo, target = ("workspace", ws_id) if ws_id and len(tabs) == 1 else ("tab", tab_id)
    vista = await cierres.preview(PreviewBody(tipo=tipo, target_id=target))
    if [p.get("pane_id") for p in vista.get("panes", [])] != [pane_id]:
        log.warning("%s: el espacio tiene otras terminales, no lo cierro", destino)
        return
    await _cerrar(cierres, tipo, target, vista, destino)


async def cerrar_espacios_vacios_de_ayudantes(terminales, cierres) -> None:
    """Al arrancar: cierra los espacios Guía/Copiloto sin pestañas ni panes que dejaron corridas anteriores."""
    snap = await terminales.snapshot(fresh=True)
    con_algo = {x.get("workspace_id") for k in ("tabs", "panes", "agents") for x in snap.get(k, [])}
    for ws in snap.get("workspaces", []):
        wid = ws.get("workspace_id")
        if ws.get("label") not in NOMBRES_AYUDANTES or not wid or wid in con_algo:
            continue
        try:
            vista = await cierres.preview(PreviewBody(tipo="workspace", target_id=wid))
            if vista.get("panes"):
                continue
            await _cerrar(cierres, "workspace", wid, vista, ws["label"])
        except TraspasoError as exc:
            log.warning("%s vacío %s: no lo cierro (%s)", ws.get("label"), wid, exc.detail)
