import json

from conftest import SID
from orquestador.board import build_board
from orquestador.digest import DigestService
from test_board import _append_assistant, make_snapshot


def _agente(projects):
    return build_board(make_snapshot("idle"), DigestService(projects))["workspaces"][0]["tabs"][0]["agents"][0]


def _plan(estados):
    cuerpo = {"id": "t", "titulo": "Tanda", "pasos": [{"texto": f"p{i}", "estado": e} for i, e in enumerate(estados)]}
    return "```plan\n" + json.dumps(cuerpo) + "\n```"


def test_la_tarjeta_trae_el_avance_del_plan(projects):
    _append_assistant(projects, "Arranco\n" + _plan(["en_curso", "pendiente", "pendiente"]))
    _append_assistant(projects, "Va uno\n" + _plan(["hecho", "en_curso", "pendiente"]))
    assert _agente(projects)["plan"] == {"id": "t", "titulo": "Tanda", "hechos": 1, "total": 3, "actual": "p1", "falla": False}


def test_sin_plan_la_tarjeta_lo_trae_en_none(projects):
    assert _agente(projects)["plan"] is None


def test_un_formulario_al_final_marca_la_tarjeta_como_pregunta(projects):
    _append_assistant(projects, 'Necesito dos datos.\n```formulario\n{"titulo": "Datos", "campos": '
                                '[{"id": "a", "pregunta": "¿Rama?", "opciones": [{"label": "main"}]}]}\n```')
    agente = _agente(projects)
    assert agente["asks_user"] is True and agente["preguntas"] == 1 and agente["pregunta_real"] is True
    assert "{" not in agente["pending"]
