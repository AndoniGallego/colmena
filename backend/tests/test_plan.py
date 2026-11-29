import json

from orquestador.plan import plan_vigente


def bloque(id_, estados, titulo="Mi plan"):
    cuerpo = {"id": id_, "titulo": titulo, "pasos": [{"texto": f"paso {i + 1}", "estado": e} for i, e in enumerate(estados)]}
    return "```plan\n" + json.dumps(cuerpo) + "\n```"


def test_sin_plan_no_hay_resumen():
    assert plan_vigente(["hola", "chau"]) is None


def test_resume_el_ultimo_plan_con_hechos_total_y_paso_actual():
    r = plan_vigente(["Arranco.\n" + bloque("a", ["en_curso", "pendiente", "pendiente"]),
                      "Listo el primero.\n" + bloque("a", ["hecho", "en_curso", "pendiente"])])
    assert r == {"id": "a", "titulo": "Mi plan", "hechos": 1, "total": 3, "actual": "paso 2", "falla": False}


def test_un_plan_terminado_no_se_muestra():
    assert plan_vigente([bloque("a", ["hecho", "omitido"])]) is None


def test_con_varios_ids_gana_el_ultimo_vigente_y_marca_fallas():
    r = plan_vigente([bloque("a", ["en_curso"]), bloque("b", ["hecho", "falla"], "Otro")])
    assert r["id"] == "b" and r["falla"] is True and r["hechos"] == 1


def test_estados_raros_cuentan_como_pendiente_y_json_roto_se_ignora():
    r = plan_vigente(["```plan\n{roto\n```", bloque("a", ["quién sabe", "hecho"])])
    assert r["hechos"] == 1 and r["actual"] == "paso 1"
