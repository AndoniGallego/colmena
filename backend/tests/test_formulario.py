from orquestador.digest import sin_bloques
from orquestador.opciones import analizar, contar_formularios, to_formulario

FORM = ('```formulario\n{"titulo": "Arranque", "campos": [{"id": "a", "pregunta": "¿Rama?", '
        '"opciones": [{"label": "main"}]}, {"id": "n", "pregunta": "Nota", "texto": true}]}\n```')


def test_formulario_valido_cuenta_como_pregunta_pendiente():
    assert contar_formularios("Contame.\n" + FORM) == 1
    assert analizar("Contame.\n" + FORM)[1] is True
    assert analizar(FORM + "\nGracias")[1] is False


def test_formulario_invalido_no_cuenta():
    roto = '```formulario\n{"campos": [{"id": "a", "pregunta": "x"}]}\n```'
    assert contar_formularios(roto) == 0
    assert analizar(roto)[1] is False
    assert to_formulario({"campos": []}) is None


def test_formulario_topes_y_ids_unicos():
    campos = [{"id": "a", "pregunta": "uno", "texto": True}, {"id": "a", "pregunta": "dos", "texto": True}]
    assert [c["id"] for c in to_formulario({"campos": campos})["campos"]] == ["a"]
    muchos = [{"id": f"c{i}", "pregunta": "p", "texto": True} for i in range(12)]
    assert len(to_formulario({"campos": muchos})["campos"]) == 8


def test_el_digest_resume_formulario_y_plan_sin_json():
    plan = '```plan\n{"id": "x", "titulo": "Mi plan", "pasos": [{"texto": "a"}]}\n```'
    texto = sin_bloques("Voy.\n" + FORM + "\n" + plan)
    assert "{" not in texto
    assert "Formulario: Arranque" in texto
    assert "Plan: Mi plan" in texto


def test_id_que_no_es_string_cae_a_la_posicion_como_en_el_front():
    campos = [{"id": 123, "pregunta": "uno", "texto": True}, {"id": ["x"], "pregunta": "dos", "texto": True},
              {"id": True, "pregunta": "tres", "texto": True}]
    assert [c["id"] for c in to_formulario({"campos": campos})["campos"]] == ["c1", "c2", "c3"]
