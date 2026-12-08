"""Los textos que el servidor arma en respuestas exitosas y eventos salen en el idioma de la pantalla."""
import asyncio
import json

from orquestador.idiomas import Catalogo, TraducirErroresMiddleware, traducir, traducir_campos

CAT = Catalogo({
    "Cambió, revisalo de nuevo": "It changed, check it again",
    "Sin actividad hace {n} min": "No activity for {n} min",
    "Docker no responde": "Docker isn't responding",
    "Terminó": "Finished",
})


def test_traduce_los_campos_pedidos_y_guarda_el_original():
    d = {"ok": False, "error": "Cambió, revisalo de nuevo", "otro": "Cambió, revisalo de nuevo"}
    out = traducir_campos(d, "en", ("error",), CAT)
    assert out == {"ok": False, "error": "It changed, check it again", "error_original": "Cambió, revisalo de nuevo",
                   "otro": "Cambió, revisalo de nuevo"}
    assert d["error"] == "Cambió, revisalo de nuevo"


def test_en_castellano_devuelve_lo_mismo():
    d = {"error": "Cambió, revisalo de nuevo"}
    assert traducir_campos(d, "es", ("error",), CAT) is d


def test_baja_por_listas_y_diccionarios_anidados():
    d = {"agentes": [{"traba": {"detalle": "Sin actividad hace 5 min"}}], "paso": "Terminó"}
    out = traducir_campos(d, "en", ("detalle", "paso"), CAT)
    assert out["agentes"][0]["traba"]["detalle"] == "No activity for 5 min"
    assert out["agentes"][0]["traba"]["detalle_original"] == "Sin actividad hace 5 min"
    assert out["paso"] == "Finished"


def test_texto_sin_traduccion_no_suma_original():
    out = traducir_campos({"error": "algo propio"}, "en", ("error",), CAT)
    assert out == {"error": "algo propio"}


def test_avisos_unidos_con_punto_medio_se_traducen_de_a_uno():
    out = traducir_campos({"aviso": "Docker no responde · Terminó"}, "en", ("aviso",), CAT)
    assert out["aviso"] == "Docker isn't responding · Finished"
    assert out["aviso_original"] == "Docker no responde · Terminó"


def test_catalogo_real_tiene_los_textos_de_pantalla():
    assert traducir("Cambió, revisalo de nuevo", "en") != "Cambió, revisalo de nuevo"
    assert traducir("Leyendo foo.py", "en") == "Reading foo.py"
    assert traducir("Sin actividad hace 7 min", "en") == "No activity for 7 min"


def _correr(cuerpo, status=200, headers=((b"x-colmena-idioma", b"en"),)):
    data = json.dumps(cuerpo).encode()
    enviados = []

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": status,
                    "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(data)).encode())]})
        await send({"type": "http.response.body", "body": data})

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(m):
        enviados.append(m)

    scope = {"type": "http", "method": "GET", "path": "/api/x", "headers": list(headers), "query_string": b""}
    asyncio.run(TraducirErroresMiddleware(app, catalogo=CAT)(scope, receive, send))
    cuerpo_out = b"".join(m.get("body", b"") for m in enviados[1:])
    return enviados[0], json.loads(cuerpo_out), cuerpo_out


def test_respuesta_ok_traduce_aviso_y_error_con_original():
    inicio, datos, crudo = _correr({"ok": True, "aviso": "Docker no responde", "entornos": []})
    assert datos["aviso"] == "Docker isn't responding"
    assert datos["aviso_original"] == "Docker no responde"
    assert int(dict(inicio["headers"])[b"content-length"]) == len(crudo)


def test_respuesta_ok_en_castellano_no_se_toca():
    _, datos, _ = _correr({"aviso": "Docker no responde"}, headers=())
    assert datos == {"aviso": "Docker no responde"}


def test_respuesta_ok_no_toca_detail():
    _, datos, _ = _correr({"detail": "Docker no responde"})
    assert datos == {"detail": "Docker no responde"}


def test_origen_pasa_sin_traducir():
    origen = {"session_id": "s", "pane_id": "w1:p1"}
    data = {"agents": [{"origen": origen, "paso": "Terminó"}]}
    assert traducir_campos(data, "en", ("paso",), CAT)["agents"][0]["origen"] == origen
