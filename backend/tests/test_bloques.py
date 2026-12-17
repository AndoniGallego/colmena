"""Parser único de bloques de mensajes: cercado, JSON tolerante y tabla de límites."""
import json
from pathlib import Path

from orquestador import bloques
from orquestador.bloques import LIMITES, de_tipos, lenient_json, primer_nivel

RUTA_JSON = Path(bloques.__file__).with_name("bloques_limites.json")


def test_limites_json_es_la_tabla():
    # El front compara contra este archivo (test de contrato): si cambia la tabla, se regenera.
    assert json.loads(RUTA_JSON.read_text(encoding="utf-8")) == LIMITES


def test_de_tipos_cierra_con_fence_igual_o_mayor():
    t = "hola\n````opciones\n```\n{}\n```\n````\nchau"
    (b,) = de_tipos(t, ("opciones",))
    assert b.tipo == "opciones" and b.cerrado and "```" in b.cuerpo and t[b.fin:] == "\nchau"


def test_de_tipos_sin_cerrar_llega_al_final():
    (b,) = de_tipos("x\n```diagrama\n{\"a\": 1}", ("diagrama",))
    assert not b.cerrado and b.fin == len("x\n```diagrama\n{\"a\": 1}")


def test_de_tipos_legado_y_otros_tipos():
    t = "```flujo\n{}\n```\n```python\nx\n```\n```pruebas\n{}\n```"
    assert [b.tipo for b in de_tipos(t, ("diagrama",), legado=True)] == ["flujo"]
    assert [b.tipo for b in de_tipos(t, ("pruebas",))] == ["pruebas"]


def test_saltar_sigue_buscando_desde_el_cuerpo():
    t = "```comando\n```comando\n{}\n```"
    vistos = de_tipos(t, ("comando",), saltar=lambda m: m.start() == 0)
    assert len(vistos) == 1 and vistos[0].inicio == len("```comando\n")


def test_primer_nivel_ignora_los_anidados():
    t = "a\n````md\n```estado\n{}\n```\n````\n```estado\n{\"hizo\": 1}\n```\n"
    infos = [b.info for b in primer_nivel(t)]
    assert infos == ["md", "estado"]


def test_lenient_json():
    assert lenient_json('{"a": 1,}') == {"a": 1}
    assert lenient_json("{“a”: 1}") == {"a": 1}
    assert lenient_json("{roto") is None


# --- modo permisivo (copiloto y guía): lo que aceptaban sus regex de antes ---
def test_permisivo_cierre_pegado_al_json():
    (b,) = de_tipos('```copiloto\n{"a": 1}```', ("copiloto",), permisivo=True)
    assert b.cerrado and lenient_json(b.cuerpo) == {"a": 1}
    assert de_tipos('```copiloto\n{"a": 1}```', ("copiloto",))[0].cerrado is False


def test_permisivo_apertura_a_mitad_de_linea():
    t = 'Listo: ```copiloto\n{"a": 1}\n```'
    assert de_tipos(t, ("copiloto",)) == []
    (b,) = de_tipos(t, ("copiloto",), permisivo=True)
    assert lenient_json(b.cuerpo) == {"a": 1}


def test_permisivo_deja_afuera_el_bloque_sin_cerrar():
    t = '```copiloto\n{"a": 1}\n```\ntexto\n```copiloto\n{"b": '
    assert [lenient_json(b.cuerpo) for b in de_tipos(t, ("copiloto",), permisivo=True)] == [{"a": 1}]


def test_permisivo_mantiene_mayusculas_info_y_fence_dentro_del_texto():
    t = '```COPILOTO extra\n{"texto": "usá ```x``` ahí"}\n```'
    (b,) = de_tipos(t, ("copiloto",), permisivo=True)
    assert b.info == "COPILOTO" and b.tipo == "copiloto" and lenient_json(b.cuerpo) == {"texto": "usá ```x``` ahí"}


def test_permisivo_cierre_pegado_y_otro_bloque_despues():
    t = '```copiloto\n{"a": 1}```\nmás\n```copiloto\n{"b": 2}\n```'
    assert [lenient_json(b.cuerpo) for b in de_tipos(t, ("copiloto",), permisivo=True)] == [{"a": 1}, {"b": 2}]


def test_el_titulo_de_la_biblioteca_no_depende_del_limite_del_diagrama():
    # Reimportar biblioteca duplicaría sus clases para el resto de la suite: se mira la definición.
    from orquestador import biblioteca
    linea = next(l for l in Path(biblioteca.__file__).read_text(encoding="utf-8").splitlines()
                 if l.startswith("TITLE_CHARS"))
    assert linea.split("#")[0].replace(" ", "") == "TITLE_CHARS=120" and biblioteca.TITLE_CHARS == LIMITES["diagrama"]["titulo"]


def test_permisivo_bloque_vacio_no_se_traga_el_siguiente():
    t = '```copiloto\n```\ntexto\n```copiloto\n{"a":1}\n```\n'
    bloques = de_tipos(t, ("copiloto",), permisivo=True)
    assert [b.cuerpo for b in bloques] == ["", '{"a":1}']


def test_tipos_tarjeta_incluye_tableros_y_graficos():
    # El front dibuja ```kanban, ```timeline y ```grafico: un ```comando citado adentro no es un pedido.
    assert {"kanban", "timeline", "grafico"} <= set(bloques.TIPOS_TARJETA)
    assert {"kanban", "timeline", "grafico"} <= set(LIMITES)
