"""Traducción de los textos que arma el servidor: castellano en el código, inglés por catálogo."""
import asyncio
import json

from orquestador import idiomas
from orquestador.idiomas import Catalogo, TraducirErroresMiddleware, idioma_de_scope


CAT = Catalogo({
    "PIN incorrecto": "Wrong PIN",
    "Las terminales no responden: {exc}": "The terminals aren't responding: {exc}",
    "la terminal ya no está": "the terminal is gone",
    "Ya hay {n} Obreras Cursor corriendo: esperá que termine una": "{n} Cursor workers are already running: wait for one to finish",
    "{path} volvió a aparecer: no lo piso. Sigue en la papelera": "{path} came back: I won't overwrite it. It's still in the trash",
})


def test_castellano_queda_tal_cual():
    assert CAT.traducir("PIN incorrecto", "es") == "PIN incorrecto"


def test_texto_exacto():
    assert CAT.traducir("PIN incorrecto", "en") == "Wrong PIN"


def test_desconocido_queda_en_castellano():
    assert CAT.traducir("algo que nadie tradujo", "en") == "algo que nadie tradujo"


def test_plantilla_con_parametros():
    assert CAT.traducir("Ya hay 2 Obreras Cursor corriendo: esperá que termine una", "en") == \
        "2 Cursor workers are already running: wait for one to finish"
    assert CAT.traducir("a/b.md volvió a aparecer: no lo piso. Sigue en la papelera", "en") == \
        "a/b.md came back: I won't overwrite it. It's still in the trash"


def test_parametro_que_tambien_es_texto_del_catalogo():
    assert CAT.traducir("Las terminales no responden: la terminal ya no está", "en") == \
        "The terminals aren't responding: the terminal is gone"


def test_parametro_con_llaves_no_rompe():
    assert CAT.traducir("Las terminales no responden: {raro}", "en") == "The terminals aren't responding: {raro}"


def test_valida_marcadores():
    try:
        Catalogo({"Hola {a}": "Hi {b}"})
    except ValueError:
        return
    raise AssertionError("tenía que rechazar marcadores distintos")


def test_valida_plantilla_demasiado_generica():
    try:
        Catalogo({"{a}: {b}": "{a}: {b}"})
    except ValueError:
        return
    raise AssertionError("tenía que rechazar una plantilla sin texto propio")


def test_idioma_de_cabecera_y_query():
    assert idioma_de_scope({"headers": [(b"x-colmena-idioma", b"en")], "query_string": b""}) == "en"
    assert idioma_de_scope({"headers": [], "query_string": b"a=1&idioma=en"}) == "en"
    assert idioma_de_scope({"headers": [(b"x-colmena-idioma", b"fr")], "query_string": b""}) == "es"
    assert idioma_de_scope({"headers": []}) == "es"


def test_catalogo_real_valida():
    assert isinstance(idiomas.CATALOGO, Catalogo)


def _correr(app, headers=()):
    enviados = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(m):
        enviados.append(m)

    scope = {"type": "http", "method": "GET", "path": "/api/x", "headers": list(headers), "query_string": b""}
    asyncio.run(TraducirErroresMiddleware(app, catalogo=CAT)(scope, receive, send))
    inicio = enviados[0]
    cuerpo = b"".join(m.get("body", b"") for m in enviados[1:])
    return inicio, cuerpo


def _app(status, cuerpo, tipo=b"application/json"):
    data = json.dumps(cuerpo).encode() if not isinstance(cuerpo, bytes) else cuerpo

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": status,
                    "headers": [(b"content-type", tipo), (b"content-length", str(len(data)).encode())]})
        await send({"type": "http.response.body", "body": data[:3], "more_body": True})
        await send({"type": "http.response.body", "body": data[3:]})
    return app


EN = [(b"x-colmena-idioma", b"en")]


def test_error_en_ingles_trae_el_original():
    inicio, cuerpo = _correr(_app(403, {"detail": "PIN incorrecto"}), EN)
    datos = json.loads(cuerpo)
    assert datos == {"detail": "Wrong PIN", "detail_original": "PIN incorrecto"}
    largo = dict(inicio["headers"])[b"content-length"]
    assert int(largo) == len(cuerpo)


def test_error_sin_cabecera_no_se_toca():
    _, cuerpo = _correr(_app(403, {"detail": "PIN incorrecto"}))
    assert json.loads(cuerpo) == {"detail": "PIN incorrecto"}


def test_respuesta_ok_no_se_toca():
    _, cuerpo = _correr(_app(200, {"detail": "PIN incorrecto"}), EN)
    assert json.loads(cuerpo) == {"detail": "PIN incorrecto"}


def test_error_que_no_es_json_no_se_toca():
    _, cuerpo = _correr(_app(500, b"PIN incorrecto", b"text/plain"), EN)
    assert cuerpo == b"PIN incorrecto"


def test_error_traduce_error_y_bloqueantes():
    _, cuerpo = _correr(_app(409, {"detail": "x", "error": "la terminal ya no está",
                                    "bloqueantes": [{"motivo": "PIN incorrecto", "id": "w1"}]}), EN)
    datos = json.loads(cuerpo)
    assert datos["error"] == "the terminal is gone"
    assert datos["bloqueantes"] == [{"motivo": "Wrong PIN", "id": "w1", "motivo_original": "PIN incorrecto"}]
    assert "detail_original" not in datos


def test_detail_objeto_traduce_mensaje():
    _, cuerpo = _correr(_app(409, {"detail": {"codigo": "x", "mensaje": "PIN incorrecto"}}), EN)
    assert json.loads(cuerpo)["detail"] == {"codigo": "x", "mensaje": "Wrong PIN"}


def test_marcador_que_queda_vacio():
    cat = Catalogo({"Faltan {n} pestaña{plural} nuevas": "{n} new tab{plural} missing"})
    assert cat.traducir("Faltan 1 pestaña nuevas", "en") == "1 new tab missing"
