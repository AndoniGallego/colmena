"""`!comando` escrito por Ando en la caja del chat: corre en modo bash de la sesión, con la escritura abierta (PIN)."""
import pytest

from conftest import PIN, make_snapshot
from orquestador.terminales import redactar
from terminales_support import aplicar_snapshot
from test_comando_sesion import _no_sleep, escrituras, linea_tipeada, pantalla_bash

URL = "/api/terminales/sesion-comando"
PANE = "w1:p1"
CMD = "git status --short"


@pytest.fixture
def on(cfg, app, enchufe):
    cfg.terminales_escritura = True
    app.state.comando_sesion.sleep = _no_sleep
    enchufe.pantallas[PANE] = lambda _op: pantalla_bash(linea_tipeada(enchufe))
    return cfg


def ventana(c):
    r = c.post("/api/terminales/ventana", json={"pin": PIN})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def post(c, token, comando=CMD, n="libre0001", pane=PANE, **extra):
    headers = {"X-Orq-Escritura": token} if token is not None else {}
    return c.post(URL, json={"id": n, "pane_id": pane, "comando": comando, **extra}, headers=headers)


def test_corre_el_comando_en_modo_bash_con_la_ventana_abierta(authed, enchufe, on):
    r = post(authed, ventana(authed))
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True, "comando": CMD, "cwd": "/tmp"}
    assert escrituras(enchufe) == [
        ("teclas", PANE, ("ctrl-e", "ctrl-u")),
        ("escribir", PANE, "!"),
        ("escribir", PANE, CMD),
        ("teclas", PANE, ("enter",)),
    ]


def test_sin_ventana_es_401_y_no_toca_nada(authed, enchufe, on):
    r = post(authed, None)
    assert r.status_code == 401
    assert escrituras(enchufe) == []
    r = post(authed, "token-falso")
    assert r.status_code == 401
    assert escrituras(enchufe) == []


def test_escritura_apagada_es_403(authed, enchufe):
    r = post(authed, "x")
    assert r.status_code == 403 and r.json()["detail"] == "escritura apagada"
    assert escrituras(enchufe) == []


@pytest.mark.parametrize("cmd", ["echo a\necho b", "echo​hola", " echo", "x" * 501, "-rf", "echo \\"])
def test_comando_invalido_es_400(authed, enchufe, on, cmd):
    r = post(authed, ventana(authed), comando=cmd)
    assert r.status_code == 400
    assert escrituras(enchufe) == []


def test_mismo_id_corre_una_sola_vez(authed, enchufe, on):
    token = ventana(authed)
    assert post(authed, token).status_code == 200
    antes = len(escrituras(enchufe))
    assert post(authed, token).status_code == 409
    assert len(escrituras(enchufe)) == antes


def test_sesion_trabajando_es_409(authed, enchufe, on):
    token = ventana(authed)
    aplicar_snapshot(enchufe, make_snapshot("working"))
    r = post(authed, token)
    assert r.status_code == 409
    assert escrituras(enchufe) == []


def test_pane_que_no_es_una_sesion_de_claude_es_404(authed, enchufe, on):
    r = post(authed, ventana(authed), pane="w2:p1")
    assert r.status_code == 404
    assert escrituras(enchufe) == []


def test_pane_protegido_es_400(authed, enchufe, on):
    token = ventana(authed)
    authed.app.state.comando_sesion.protected_panes = lambda: {PANE}
    assert post(authed, token).status_code == 400
    assert escrituras(enchufe) == []


def test_si_la_entrada_no_quedo_en_modo_bash_se_borra(authed, enchufe, on):
    enchufe.pantallas[PANE] = lambda _op: pantalla_bash("hola")
    r = post(authed, ventana(authed))
    assert r.status_code == 409
    assert ("teclas", PANE, ("enter",)) not in escrituras(enchufe)


def test_audita_y_avisa(authed, enchufe, on):
    avisos = []

    async def notify(title, body, tag, pane_id=""):
        avisos.append((title, body, tag, pane_id))

    authed.app.state.comando_sesion.notify = notify
    assert post(authed, ventana(authed)).status_code == 200
    audit = authed.get("/api/terminales/auditoria").json()["entradas"]
    assert audit[0]["accion"] == "comando_libre" and audit[0]["ok"] is True
    assert audit[0]["comando"] == redactar(CMD) and audit[0]["pane_id"] == PANE
    assert avisos and avisos[0][2] == "terminal-comando-sesion" and avisos[0][3] == PANE


def test_limite_de_frecuencia(authed, enchufe, on):
    token = ventana(authed)
    codes = [post(authed, token, comando=f"echo {i}", n=f"libre{i:04d}").status_code for i in range(7)]
    assert codes[:6] == [200] * 6 and codes[6] == 429


def test_sin_login_es_401(client, on):
    assert post(client, "x").status_code == 401


def test_otro_origen_es_403_y_get_405(authed, enchufe, on):
    r = authed.post(URL, json={"id": "libre0001", "pane_id": PANE, "comando": CMD},
                    headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert escrituras(enchufe) == []
    assert authed.get(URL).status_code == 405


def test_cuerpo_extra_es_400(authed, on):
    r = post(authed, ventana(authed), mid="x")
    assert r.status_code == 400
