"""Selector de autonomía: PIN solo para subir a Automática (primero el PIN, después la sesión); nunca relanza si no está quieta.

Los casos con URL son del alias viejo /modo-auto; los de URL_NIVEL, del endpoint nuevo."""
import pytest

from conftest import PIN, SID
from orquestador.enchufe import NoDisponible, NoExiste, Ocupada

URL = f"/api/sesiones/{SID}/modo-auto"
URL_NIVEL = f"/api/sesiones/{SID}/autonomia"


@pytest.fixture
def en_guardian(app, monkeypatch):
    def poner(pane="g1:p1", status="idle", modo="default", kind="claude"):
        agent = {"pane_id": pane, "kind": kind, "status": status, "session_id": SID, "cwd": "/tmp", "title": "t"}
        if modo is not None:
            agent["modo"] = modo
        board = {"workspaces": [{"tabs": [{"agents": [agent]}]}]}

        async def current():
            return board

        monkeypatch.setattr(app.state.hub, "current", current)

    poner()
    return poner


class _Elevar:
    def __init__(self):
        self.llamadas = []
        self.niveles = []
        self.error = None

    async def __call__(self, sesion_id, modo):
        self.llamadas.append(sesion_id)
        self.niveles.append(modo)
        if self.error is not None:
            raise self.error


@pytest.fixture
def elevar(app, monkeypatch):
    e = _Elevar()
    monkeypatch.setattr(app.state.enchufe, "cambiar_modo", e, raising=False)
    return e


def test_sin_pin_403_aunque_no_exista(authed, elevar):
    r = authed.post("/api/sesiones/no-existe/modo-auto", json={"pin": "00000000"})
    assert r.status_code == 403 and r.json() == {"detail": "PIN incorrecto"} and elevar.llamadas == []


def test_pin_ausente_403(authed, en_guardian, elevar):
    r = authed.post(URL, json={})
    assert r.status_code == 403 and r.json() == {"detail": "PIN incorrecto"} and elevar.llamadas == []


def test_exceso_429(authed, en_guardian, elevar):
    rs = [authed.post(URL, json={"pin": "00000000"}) for _ in range(12)]
    r429 = next(r for r in rs if r.status_code == 429)
    assert int(r429.headers["Retry-After"]) > 0 and elevar.llamadas == []


def test_sesion_desconocida_404(authed, en_guardian, elevar):
    r = authed.post("/api/sesiones/otra-sesion/modo-auto", json={"pin": PIN})
    assert r.status_code == 404 and elevar.llamadas == []


def test_pane_no_guardian_404(authed, en_guardian, elevar):
    en_guardian(pane="w1:p1")
    assert authed.post(URL, json={"pin": PIN}).status_code == 404 and elevar.llamadas == []


def test_no_claude_400(authed, en_guardian, elevar):
    en_guardian(kind="shell")
    assert authed.post(URL, json={"pin": PIN}).status_code == 400 and elevar.llamadas == []


def test_interna_400(authed, en_guardian, elevar):
    elevar.error = ValueError("solo una sesión de Claude común puede cambiar de nivel")
    assert authed.post(URL, json={"pin": PIN}).status_code == 400


@pytest.mark.parametrize("status", ["working", "unknown"])
def test_trabajando_409(authed, en_guardian, elevar, status):
    en_guardian(status=status)
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 409 and r.json() == {"detail": "Esperá a que termine"} and elevar.llamadas == []


def test_blocked_409(authed, en_guardian, elevar):
    en_guardian(status="blocked")
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 409 and "pedido de permiso" in r.json()["detail"] and elevar.llamadas == []


def test_ocupada_en_el_nucleo_409(authed, en_guardian, elevar):
    elevar.error = Ocupada("sesión ocupada")
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 409 and r.json() == {"detail": "Esperá a que termine"}


def test_no_existe_en_el_nucleo_404(authed, en_guardian, elevar):
    elevar.error = NoExiste("no existe")
    assert authed.post(URL, json={"pin": PIN}).status_code == 404


def test_ya_auto_igual_le_pregunta_al_guardian(authed, en_guardian, elevar):
    # El modo que informa Claude puede no coincidir con el del guardián (Shift+Tab): decide el guardián.
    en_guardian(modo="auto")
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 200 and r.json() == {"ok": True, "modo": "auto", "nivel": "auto"} and elevar.llamadas == ["g1:p1"]


@pytest.mark.parametrize("status", ["idle", "done"])
def test_exito_200(authed, en_guardian, elevar, status):
    en_guardian(status=status, modo="default")
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 200 and r.json() == {"ok": True, "modo": "auto", "nivel": "auto"} and elevar.llamadas == ["g1:p1"]
    assert elevar.niveles == ["auto"]


def test_falla_al_relanzar_502_mensaje_fijo(authed, en_guardian, elevar):
    elevar.error = NoDisponible("detalle interno /ruta/secreta")
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 502 and r.json() == {"detail": "No se pudo cambiar el nivel"}


def test_502_volvio_al_modo_anterior(authed, en_guardian, elevar):
    from orquestador.guardian import protocolo

    elevar.error = NoDisponible(protocolo.MSG_VOLVIO_MODO_ANTERIOR)
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 502 and r.json() == {
        "detail": "No se pudo cambiar el nivel: la sesión volvió al modo anterior"
    }


def test_502_claude_quedo_cerrado(authed, en_guardian, elevar):
    from orquestador.guardian import protocolo

    elevar.error = NoDisponible(protocolo.MSG_CLAUDE_CERRADO)
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 502 and r.json() == {
        "detail": "No se pudo cambiar el nivel: Claude quedó cerrado; retomala"
    }


def test_exito_actualiza_el_modo_conocido_y_refresca_el_tablero(app, authed, en_guardian, elevar, monkeypatch):
    from orquestador.ganchos.mensaje import Ids, MensajeGancho

    app.state.estados.recibir(
        MensajeGancho("SessionStart", "global", Ids("g1:p1", None, None, None, SID), {"permission_mode": "default"}),
        "g1:p1",
    )
    refrescos = []

    async def refresh(force=False):
        refrescos.append(force)
        return {}

    monkeypatch.setattr(app.state.hub, "refresh", refresh)
    r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 200
    assert app.state.estados.estado_de("g1:p1").modo == "auto" and refrescos == [True]


@pytest.mark.parametrize("cuerpo", [["x"], {"pin": 3}, "pin"])
def test_cuerpo_invalido_422_sin_eco(authed, en_guardian, elevar, cuerpo):
    r = authed.post(URL, json=cuerpo)
    assert r.status_code == 422 and PIN not in r.text and elevar.llamadas == []


def test_pide_sesion(client, elevar):
    assert client.post(URL, json={"pin": PIN}).status_code == 401 and elevar.llamadas == []


def test_400_de_valueerror_no_expone_el_texto_interno(authed, en_guardian, elevar, caplog):
    elevar.error = ValueError("detalle interno /ruta/secreta")
    with caplog.at_level("WARNING"):
        r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 400 and "secreta" not in r.text
    assert r.json() == {"detail": "Esa sesión no puede cambiar de nivel"}
    assert "detalle interno /ruta/secreta" in caplog.text


def test_502_de_terminales_no_expone_el_texto_interno(app, authed, en_guardian, elevar, monkeypatch, caplog):
    from orquestador.enchufe import TerminalesError

    async def current():
        raise TerminalesError("socket /run/interno roto")

    monkeypatch.setattr(app.state.hub, "current", current)
    with caplog.at_level("WARNING"):
        r = authed.post(URL, json={"pin": PIN})
    assert r.status_code == 502 and "interno" not in r.text
    assert r.json() == {"detail": "Las terminales no responden"}
    assert "socket /run/interno roto" in caplog.text


def test_502_se_elige_por_las_constantes_del_guardian_no_por_texto_repetido(authed, en_guardian, elevar, monkeypatch):
    from orquestador.guardian import protocolo

    monkeypatch.setattr(protocolo, "MSG_CLAUDE_CERRADO", "otra redacción: cerrado")
    monkeypatch.setattr(protocolo, "MSG_VOLVIO_MODO_ANTERIOR", "otra redacción: volvió")
    elevar.error = NoDisponible(protocolo.MSG_CLAUDE_CERRADO)
    assert "quedó cerrado" in authed.post(URL, json={"pin": PIN}).json()["detail"]
    elevar.error = NoDisponible(protocolo.MSG_VOLVIO_MODO_ANTERIOR)
    assert "volvió al modo anterior" in authed.post(URL, json={"pin": PIN}).json()["detail"]


def test_502_al_elevar_loguea_la_excepcion(authed, en_guardian, elevar, caplog):
    elevar.error = NoDisponible("no se pudo cambiar de nivel: Claude quedó cerrado")
    with caplog.at_level("WARNING"):
        authed.post(URL, json={"pin": PIN})
    assert "NoDisponible" in caplog.text and "Claude quedó cerrado" in caplog.text


# --- Endpoint nuevo /autonomia ---


@pytest.mark.parametrize("nivel", ["default", "acceptEdits"])
def test_bajar_o_ir_a_acepta_ediciones_sin_pin(authed, en_guardian, elevar, nivel):
    en_guardian(modo="auto")
    r = authed.post(URL_NIVEL, json={"nivel": nivel})
    assert r.status_code == 200 and r.json() == {"ok": True, "modo": nivel, "nivel": nivel}
    assert elevar.llamadas == ["g1:p1"] and elevar.niveles == [nivel]


def test_subir_a_auto_sin_pin_403(authed, en_guardian, elevar):
    r = authed.post(URL_NIVEL, json={"nivel": "auto"})
    assert r.status_code == 403 and r.json() == {"detail": "PIN incorrecto"} and elevar.llamadas == []


def test_subir_a_auto_pin_antes_de_buscar_la_sesion(authed, elevar):
    r = authed.post("/api/sesiones/no-existe/autonomia", json={"nivel": "auto", "pin": "00000000"})
    assert r.status_code == 403 and elevar.llamadas == []


def test_subir_a_auto_con_pin_200(authed, en_guardian, elevar):
    r = authed.post(URL_NIVEL, json={"nivel": "auto", "pin": PIN})
    assert r.status_code == 200 and elevar.niveles == ["auto"]


def test_subir_a_auto_exceso_429_con_retry_after(authed, en_guardian, elevar):
    rs = [authed.post(URL_NIVEL, json={"nivel": "auto", "pin": "00000000"}) for _ in range(12)]
    r429 = next(r for r in rs if r.status_code == 429)
    assert int(r429.headers["Retry-After"]) > 0 and elevar.llamadas == []


@pytest.mark.parametrize("nivel", ["bypassPermissions", "dontAsk", "plan", "manual", "copiloto", "", None, 3])
def test_nivel_invalido_422(authed, en_guardian, elevar, nivel):
    r = authed.post(URL_NIVEL, json={"nivel": nivel, "pin": PIN})
    assert r.status_code == 422 and PIN not in r.text and elevar.llamadas == []


def test_mismo_nivel_informado_igual_va_al_guardian(authed, en_guardian, elevar):
    en_guardian(modo="acceptEdits")
    r = authed.post(URL_NIVEL, json={"nivel": "acceptEdits"})
    assert r.status_code == 200 and elevar.niveles == ["acceptEdits"]


@pytest.mark.parametrize("status,texto", [("working", "Esperá a que termine"), ("blocked", "pedido de permiso")])
def test_ocupada_409(authed, en_guardian, elevar, status, texto):
    en_guardian(status=status, modo="auto")
    r = authed.post(URL_NIVEL, json={"nivel": "default"})
    assert r.status_code == 409 and texto in r.json()["detail"] and elevar.llamadas == []


def test_bajar_sesion_desconocida_404(authed, en_guardian, elevar):
    assert authed.post("/api/sesiones/otra-sesion/autonomia", json={"nivel": "default"}).status_code == 404


def test_nivel_pide_sesion(client, elevar):
    assert client.post(URL_NIVEL, json={"nivel": "default"}).status_code == 401 and elevar.llamadas == []


def test_bajar_actualiza_el_modo_conocido(app, authed, en_guardian, elevar):
    from orquestador.ganchos.mensaje import Ids, MensajeGancho

    en_guardian(modo="auto")
    app.state.estados.recibir(
        MensajeGancho("SessionStart", "global", Ids("g1:p1", None, None, None, SID), {"permission_mode": "auto"}),
        "g1:p1",
    )
    assert authed.post(URL_NIVEL, json={"nivel": "acceptEdits"}).status_code == 200
    assert app.state.estados.estado_de("g1:p1").modo == "acceptEdits"


def test_guardian_viejo_dice_que_hay_que_actualizarlo(authed, en_guardian, elevar):
    elevar.error = NoDisponible("Actualizá el guardián: no sabe cambiar el nivel de una sesión")
    r = authed.post(URL_NIVEL, json={"nivel": "default"})
    assert r.status_code == 502 and r.json() == {"detail": "Actualizá el guardián para cambiar de nivel"}
