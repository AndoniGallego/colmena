"""Los cuatro estados de una sesión: Trabajando, Te necesita, Terminó y Quieta."""
import pytest

from orquestador.fase import cierre_terminado, fase_de, termino_real


def ag(**kw):
    base = {"status": "idle", "asks_user": False, "fondo": [], "estado": None}
    base.update(kw)
    return base


@pytest.mark.parametrize("estado,esperado", [
    ({"hizo": "Listo"}, True),
    ({"hizo": "Listo", "falta": "tests"}, True),
    ({"hizo": "Listo", "pide": "¿mergeo?"}, False),
    ({"falta": "todo"}, True),
    ({"falta": "x", "pide": "y"}, False),
    (None, False),
    ({}, False),
    ("roto", False),
])
def test_cierre_terminado(estado, esperado):
    assert cierre_terminado(estado) is esperado


def test_permiso_te_necesita():
    assert fase_de(ag(status="blocked")) == "necesita"


def test_pregunta_te_necesita_aunque_tenga_abejas():
    assert fase_de(ag(asks_user=True, fondo=[{"id": "t"}])) == "necesita"


def test_traba_te_necesita_aunque_trabaje():
    assert fase_de(ag(status="working", traba={"tipo": "colgada"})) == "necesita"


def test_trabajando_por_claude_o_por_sus_abejas():
    assert fase_de(ag(status="working")) == "trabajando"
    assert fase_de(ag(fondo=[{"id": "t"}])) == "trabajando"
    assert fase_de(ag(status="done", subagentes_trabajando=2)) == "trabajando"
    assert fase_de(ag(trabajadores=[{"id": "t", "estado": "corriendo"}])) == "trabajando"
    assert fase_de(ag(trabajadores=[{"id": "t", "estado": "ok"}])) == "quieta"


def test_termino_solo_con_la_marca_del_back():
    assert fase_de(ag(termino=True)) == "termino"
    assert fase_de(ag(status="done", estado={"hizo": "Listo"})) == "quieta"


def test_quieta_por_defecto():
    assert fase_de(ag()) == "quieta"
    assert fase_de(ag(status="done")) == "quieta"


def test_traba_no_es_termino_real_ni_avisa_terminado():
    assert not termino_real({"status": "idle", "traba": {"desde": 1}, "estado": {"hizo": "Listo"}})


def test_unknown_como_el_front():
    assert fase_de({"status": "unknown"}) == "unknown"
