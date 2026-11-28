import asyncio
import sys

import pytest

from orquestador.claude_cli import ClaudeTimeout, json_suelto, modelo_valido, run_claude
from orquestador.estado_sesiones import agentes_del_tablero
from orquestador.subagentes import iso_a_epoch


def test_iso_a_epoch_acepta_z_y_rechaza_basura():
    assert iso_a_epoch("2026-11-28T00:00:00Z") == iso_a_epoch("2026-11-28T00:00:00+00:00")
    assert iso_a_epoch("no es fecha") is None
    assert iso_a_epoch(None) is None


@pytest.mark.parametrize("modelo,vacio_ok,esperado", [
    ("claude-opus-4", False, True), ("", False, False), ("", True, True),
    ("-x", True, False), ("a b", True, False), (None, True, False), ("a" * 81, True, False),
])
def test_modelo_valido(modelo, vacio_ok, esperado):
    assert modelo_valido(modelo, vacio_ok=vacio_ok) is esperado


def test_json_suelto():
    assert json_suelto('basura {"a": 1} cola') == {"a": 1}
    assert json_suelto("sin json") is None
    assert json_suelto("{no es json}") is None
    assert json_suelto("{}") == {}


def test_run_claude_devuelve_salida_y_mata_por_timeout():
    rc, out, _ = asyncio.run(run_claude([sys.executable, "-c", "print('hola')"], b"", ".", {}))
    assert (rc, out.strip()) == (0, b"hola")
    with pytest.raises(ClaudeTimeout):
        asyncio.run(run_claude([sys.executable, "-c", "import time; time.sleep(30)"], b"", ".", {}, timeout=0.3))


def test_agentes_del_tablero_tolera_none_y_recorre_pestanas():
    assert list(agentes_del_tablero(None)) == []
    board = {"workspaces": [{"tabs": [{"agents": [{"pane_id": "a"}]}, {"agents": [{"pane_id": "b"}]}]}, {}]}
    assert [a["pane_id"] for a in agentes_del_tablero(board)] == ["a", "b"]
