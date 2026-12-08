import asyncio
import json

import pytest

from orquestador.push import PushService, traducir_aviso
from test_push import APPLE, FCM, KEYS, Clock, Recorder, clock, pclient, push_app, sender, subscribe_body  # noqa: F401


def con_idioma(endpoint, idioma=None, **prefs):
    body = subscribe_body(endpoint, **prefs)
    if idioma is not None:
        body["idioma"] = idioma
    return body


def test_la_suscripcion_guarda_el_idioma_y_se_actualiza_al_re_registrar(pclient, push_app):
    svc = push_app[1]
    assert pclient.post("/api/push/subscribe", json=con_idioma(APPLE)).status_code == 200
    assert svc.store.subs[0]["idioma"] == "es"
    assert pclient.post("/api/push/subscribe", json=con_idioma(APPLE, "en")).status_code == 200
    assert len(svc.store.subs) == 1 and svc.store.subs[0]["idioma"] == "en"
    assert pclient.post("/api/push/subscribe", json=con_idioma(APPLE, "klingon")).status_code == 200
    assert svc.store.subs[0]["idioma"] == "es"


def _suscribir(svc, endpoint, idioma=None):
    entry = {"endpoint": endpoint, "keys": dict(KEYS), "device": "d", "prefs": {"texto": True}}
    if idioma:
        entry["idioma"] = idioma
    assert svc.store.upsert(entry)


def test_cada_suscripcion_recibe_el_aviso_en_su_idioma(tmp_path, sender, clock):
    svc = PushService(tmp_path, sender=sender, clock=clock)
    _suscribir(svc, APPLE, "en")
    _suscribir(svc, FCM)  # vieja, sin campo: castellano
    event = {"kind": "asks", "session_id": "", "name": "Mi sesión", "pending": "algo", "pane_id": "p1"}
    asyncio.run(svc.dispatch(event))
    por_endpoint = {e: m for e, m, _ in sender.sent}
    assert por_endpoint[APPLE]["title"] == "Mi sesión is asking you something"
    assert por_endpoint[APPLE]["idioma"] == "en"
    assert por_endpoint[FCM]["title"] == "Mi sesión te pregunta"
    assert "idioma" not in por_endpoint[FCM]
    # el registro guarda el castellano original
    assert svc.avisos.items[-1]["titulo"] == "Mi sesión te pregunta"


def test_el_cierre_de_notificaciones_no_se_traduce_pero_lleva_el_idioma(tmp_path, sender, clock):
    svc = PushService(tmp_path, sender=sender, clock=clock)
    _suscribir(svc, APPLE, "en")
    asyncio.run(svc._deliver(svc.store.subs[0], {"kind": "cerrar", "tags": ["t1"]}))
    assert sender.sent[0][1] == {"kind": "cerrar", "tags": ["t1"], "idioma": "en"}


def test_texto_apagado_sale_generico_y_traducido(tmp_path, sender, clock):
    svc = PushService(tmp_path, sender=sender, clock=clock)
    svc.store.upsert({"endpoint": APPLE, "keys": dict(KEYS), "device": "d", "prefs": {"texto": False}, "idioma": "en"})
    asyncio.run(svc.dispatch_traba("Mi sesión", "Sin actividad hace 12 min"))
    msg = sender.sent[0][1]
    assert msg["title"] == "A session seems stuck"
    assert msg["body"] == "Check the session in Colmena."


@pytest.mark.parametrize("es,en", [
    ("Pedido de pestaña", "Tab request"),
    ("⚠ Toca Colmena: Pedido de Obrera Claude", "⚠ Touches Colmena: Claude worker request"),
    ("Prueba: Cierre del día", "Test: End of day"),
    ("Prueba: Sesión de prueba te pregunta", "Test: Test session is asking you something"),
    ("Ana quiere abrir una pestaña en /repo", "Ana wants to open a tab in /repo"),
    ("Ana quiere abrir 2 pestañas en la tarjeta «API» · 1 con mensaje para Claude: «hacé esto»",
     "Ana wants to open 2 tabs in the card «API» · 1 with a message for Claude: «hacé esto»"),
    ("Ana quiere abrir una pestaña en /repo · 1 con mensaje para Claude: «x»",
     "Ana wants to open a tab in /repo · 1 with a message for Claude: «x»"),
    ("Ana quiere despertar a Mi sesión a las 09:30", "Ana wants to wake Mi sesión up at 09:30"),
    ("Ana quiere despertar a Mi sesión cuando termine el pipeline del MR !7",
     "Ana wants to wake Mi sesión up when the pipeline of MR !7 finishes"),
    ("Ana quiere despertar a Beto cuando termine Carla", "Ana wants to wake Beto up when Carla finishes"),
    ("El de «Beto» era para las 09:30 y la notebook estaba apagada o suspendida.",
     "The one for «Beto» was due at 09:30 and the laptop was off or asleep."),
    ("Comando en mi espacio", "Command in mi espacio"),
    ("bash · desde la PC", "bash · from the PC"),
    ("Desde el iPhone", "From the iPhone"),
    ("Terminó 1 · te esperan 2 · 3 ramas sin integrar", "1 finished · 2 waiting for you · 3 unmerged branches"),
    ("3 propuestas · 1 error · respuesta mediana 4 min", "3 proposals · 1 error · median response 4 min"),
    ("Falló el pipeline", "The pipeline failed"),
    ("Ana comentó en tu MR (+2)", "Ana commented on your MR (+2)"),
    ("repo !5: titulo — se lo paso a Beto cuando termine", "repo !5: titulo — I'll pass it to Beto when it finishes"),
    ("Se cayó api (proj), código 137", "api went down (proj), code 137"),
    ("Se cayó api (proj)", "api went down (proj)"),
    ("Quiere correr un comando", "Wants to run a command"),
])
def test_textos_compuestos_se_traducen_por_partes(es, en):
    assert traducir_aviso(es, "en") == en
    assert traducir_aviso(es, "es") == es


def test_lo_que_no_esta_en_el_catalogo_sale_igual():
    assert traducir_aviso("repo !5: algo raro · otra cosa", "en") == "repo !5: algo raro · otra cosa"
    assert traducir_aviso("", "en") == ""


def test_el_listado_de_avisos_sale_traducido_segun_la_cabecera(pclient, push_app):
    svc = push_app[1]
    svc.avisos.add("asks", "Ana te pregunta", "Quiere correr un comando", False, motivo="en la app")
    es = pclient.get("/api/avisos").json()["items"][0]
    assert (es["titulo"], es["cuerpo"]) == ("Ana te pregunta", "Quiere correr un comando")
    en = pclient.get("/api/avisos", headers={"X-Colmena-Idioma": "en"}).json()["items"][0]
    assert en["titulo"] == "Ana is asking you something"
    assert en["cuerpo"] == "Wants to run a command"
    assert en["motivo"] == "en la app"
    # el registro guardado sigue en castellano
    assert svc.avisos.items[0]["titulo"] == "Ana te pregunta"
