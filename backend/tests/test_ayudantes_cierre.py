import asyncio

from orquestador.ayudantes_cierre import cerrar_espacios_vacios_de_ayudantes, cerrar_pane_ayudante
from orquestador.cierre import CierreService
from orquestador.enchufe import FakeTerminales
from orquestador.enchufe.vista import como_snapshot
from orquestador.locks import PaneLocks
from orquestador.state import StateStore


def run(coro):
    return asyncio.run(coro)


def _snap():
    def ws(wid, label):
        return {"workspace_id": wid, "label": label}

    def tab(wid, n):
        return {"tab_id": f"{wid}:t{n}", "workspace_id": wid, "label": str(n), "pane_count": 1}

    def pane(wid, n):
        return {"pane_id": f"{wid}:p{n}", "tab_id": f"{wid}:t{n}", "workspace_id": wid}

    return {
        "workspaces": [ws("w1", "Alpha"), ws("w2", "Guía"), ws("w3", "Copiloto"), ws("w4", "Guía"), ws("w5", "Copiloto")],
        "tabs": [tab("w1", 1), tab("w2", 1), tab("w3", 1), tab("w3", 2), tab("w5", 1)],
        "panes": [pane("w1", 1), pane("w2", 1), pane("w3", 1), pane("w3", 2), pane("w5", 1)],
        "agents": [],
    }


class _Terminales:
    def __init__(self, t):
        self.t = t

    async def snapshot(self, fresh=False):
        return como_snapshot(await self.t.tablero())


def _stack(tmp_path):
    t = FakeTerminales.desde_snapshot(_snap())
    cierres = CierreService(t, StateStore(tmp_path), PaneLocks(), lambda: set(), ["Super orquestador"])
    return t, _Terminales(t), cierres


def test_ayudante_unico_en_su_espacio_cierra_el_espacio(tmp_path):
    t, term, cierres = _stack(tmp_path)
    run(cerrar_pane_ayudante(term, cierres, "w2:p1", "Guía"))
    assert t.calls_of("cerrar") == [("cerrar", "w2")]


def test_ayudante_con_otras_pestanas_cierra_solo_la_suya(tmp_path):
    t, term, cierres = _stack(tmp_path)
    run(cerrar_pane_ayudante(term, cierres, "w3:p1", "Copiloto"))
    assert t.calls_of("cerrar") == [("cerrar", "w3:t1")]


def test_cierra_espacios_de_ayudante_vacios_y_nada_mas(tmp_path):
    t, term, cierres = _stack(tmp_path)
    run(cerrar_espacios_vacios_de_ayudantes(term, cierres))
    assert t.calls_of("cerrar") == [("cerrar", "w4")]
