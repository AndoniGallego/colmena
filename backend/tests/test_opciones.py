import json
from pathlib import Path

import pytest

from orquestador.opciones import analizar, bloques_de, contar_formularios, signature, to_formulario, to_opciones

CASOS = json.loads((Path(__file__).resolve().parents[2] / "frontend/src/lib/opciones.casos.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("caso", CASOS["to_opciones"], ids=lambda c: c["nombre"])
def test_to_opciones_igual_que_el_front(caso):
    assert to_opciones(caso["entrada"]) == caso["salida"]


@pytest.mark.parametrize("caso", CASOS["texto"], ids=lambda c: c["nombre"])
def test_tarjetas_de_un_mensaje(caso):
    assert analizar(caso["texto"]) == (caso["preguntas"], caso["termina"])


@pytest.mark.parametrize("caso", CASOS["firma"], ids=lambda c: c["id"])
def test_firma_igual_que_el_stepper(caso):
    assert signature(caso["id"], caso["preguntas"]) == caso["sig"]


@pytest.mark.parametrize("caso", CASOS["to_formulario"], ids=lambda c: c["nombre"])
def test_to_formulario_casos(caso):
    assert to_formulario(caso["entrada"]) == caso["salida"]


def _bloque(tipo, cuerpo):
    return f"```{tipo}\n{json.dumps(cuerpo, ensure_ascii=False)}\n```"


_OPC = {"pregunta": "Uno", "opciones": [{"label": "A"}, {"label": "B"}]}
_FORM = {"titulo": "Datos", "campos": [{"id": "x", "pregunta": "¿Cuál?", "opciones": [{"label": "A"}]}]}


def test_bloques_en_orden():
    texto = "\n\n".join([_bloque("opciones", _OPC), _bloque("formulario", _FORM), _bloque("opciones", {**_OPC, "pregunta": "Dos"})])
    bs = bloques_de(texto)
    assert [b["tipo"] for b in bs] == ["opciones", "formulario", "opciones"]
    assert bs[1]["titulo"] == "Datos" and bs[1]["campos"][0]["id"] == "x"
    assert bs[2]["pregunta"] == "Dos" and len(bs[0]["opciones"]) == 2


def test_bloques_solo_los_validos():
    texto = _bloque("opciones", {"pregunta": "x", "opciones": []}) + "\n\n" + _bloque("formulario", {"campos": []}) + "\n\n" + _bloque("formulario", _FORM)
    assert [b["tipo"] for b in bloques_de(texto)] == ["formulario"]


def test_signature_sin_formularios_no_cambia():
    p = to_opciones(_OPC)
    assert signature("s", [p]) == signature("s", [p], [])
    f1 = to_formulario(_FORM)
    f2 = to_formulario({**_FORM, "titulo": "Otros"})
    assert signature("s", [p], [f1]) != signature("s", [p])
    assert signature("s", [], [f1]) != signature("s", [], [f2])


def test_contar_formularios_no_cambia():
    assert contar_formularios(_bloque("formulario", _FORM)) == 1
    assert contar_formularios(_bloque("formulario", {"campos": []}) + _bloque("opciones", _OPC)) == 0
    assert contar_formularios(_bloque("formulario", _FORM) + "\n\n" + _bloque("formulario", _FORM)) == 2
