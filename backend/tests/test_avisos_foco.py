import asyncio
import json

import pytest

from conftest import SID
from orquestador.avisos_foco import FocoStore, hasta_desde_hora
from orquestador.push import Prefs, PushService, PushStore

APPLE = "https://web.push.apple.com/QGxyz"
FCM = "https://fcm.googleapis.com/fcm/send/abc"
KEYS = {"p256dh": "BPubKeyPubKeyPubKeyPubKey", "auth": "AuthSecretAuth12"}
SID2 = "11111111-2222-4333-8444-555555555555"


class Recorder:
    def __init__(self):
        self.sent = []

    def __call__(self, info, data, vapid, claims, timeout):
        self.sent.append((info["endpoint"], json.loads(data)))


class Clock:
    def __init__(self, now=1000.0):
        self.now = now

    def __call__(self):
        return self.now


class Timers:
    def __init__(self):
        self.pending = []

    def __call__(self, delay, fn):
        handle = type("H", (), {"cancelled": False})()
        entry = [delay, fn, handle]

        def cancel():
            handle.cancelled = True
            if entry in self.pending:
                self.pending.remove(entry)

        handle.cancel = cancel
        self.pending.append(entry)
        return handle


def flush(svc, timers):
    async def run():
        while timers.pending:
            _, fn, handle = timers.pending.pop(0)
            if not handle.cancelled:
                fn()
        await asyncio.gather(*list(svc._tasks))

    asyncio.run(run())


@pytest.fixture
def sender():
    return Recorder()


@pytest.fixture
def wall():
    return Clock(1_800_000_000.0)


@pytest.fixture
def svc_t(tmp_path, sender, wall):
    timers = Timers()
    svc = PushService(tmp_path, sender=sender, clock=Clock(), wall=wall, call_later=timers)
    svc.store.upsert({"endpoint": APPLE, "keys": KEYS, "device": "iPhone", "prefs": Prefs().model_dump(),
                      "politica": 3})
    return svc, timers


def done(sid=SID, name="Uno", pending="listo"):
    return {"kind": "done", "session_id": sid, "name": name, "pending": pending}


def test_varios_terminaron_en_pocos_minutos_salen_en_un_solo_push(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done(SID2, "Dos")))
    assert sender.sent == []
    assert [e["kind"] for e in svc.avisos.items] == ["done", "done"]
    flush(svc, timers)
    assert len(sender.sent) == 1
    msg = sender.sent[0][1]
    assert msg["title"] == "Terminaron 2 sesiones"
    assert "Uno" in msg["body"] and "Dos" in msg["body"]
    assert msg["tag"] == "done-grupo"
    assert all(e["entregado"] for e in svc.avisos.items)


def test_un_solo_terminó_sale_con_su_titulo_de_siempre(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    flush(svc, timers)
    assert [m["title"] for _, m in sender.sent] == ["Uno terminó"]
    assert sender.sent[0][1]["session_id"] == SID


def test_lo_que_bloquea_sale_al_instante(svc_t, sender):
    svc, _ = svc_t
    asyncio.run(svc.dispatch({"kind": "asks", "session_id": SID, "name": "Uno", "pending": "¿Sigo?"}))
    assert len(sender.sent) == 1


def test_terminó_mirando_la_app_no_junta_ni_manda(svc_t, sender):
    svc, timers = svc_t
    svc.presencia.connect("dev12345")
    svc.presencia.report("dev12345", True)
    asyncio.run(svc.dispatch(done()))
    flush(svc, timers)
    assert sender.sent == []
    assert svc.avisos.items[-1]["motivo"] == "en la app"


def test_modo_foco_retiene_los_terminó_y_resume_al_salir(svc_t, sender):
    svc, timers = svc_t
    svc.poner_foco(True)
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done(SID2, "Dos")))
    flush(svc, timers)
    assert sender.sent == []
    assert svc.avisos.items[-1]["motivo"] == "en foco"
    resumen = asyncio.run(svc.salir_foco())
    assert resumen == {"n": 2, "nombres": ["Uno", "Dos"]}
    assert len(sender.sent) == 1
    assert sender.sent[0][1]["title"] == "Mientras estabas en foco terminaron 2"
    assert svc.foco.estado()["activo"] is False
    assert svc.foco.estado()["retenidos"] == 0


def test_modo_foco_no_retiene_lo_que_bloquea(svc_t, sender):
    svc, _ = svc_t
    svc.poner_foco(True)
    asyncio.run(svc.dispatch({"kind": "blocked", "session_id": SID, "name": "Uno", "pending": ""}))
    assert len(sender.sent) == 1


def test_salir_del_foco_mirando_la_app_devuelve_el_resumen_sin_push(svc_t, sender):
    svc, _ = svc_t
    svc.poner_foco(True)
    asyncio.run(svc.dispatch(done()))
    svc.presencia.connect("dev12345")
    svc.presencia.report("dev12345", True)
    assert asyncio.run(svc.salir_foco()) == {"n": 1, "nombres": ["Uno"]}
    assert sender.sent == []


def test_foco_con_hora_de_fin_sale_solo_y_manda_el_resumen(svc_t, sender, wall):
    svc, timers = svc_t
    svc.poner_foco(True, hasta=wall.now + 3600)
    asyncio.run(svc.dispatch(done()))
    assert any(d == pytest.approx(3600) for d, _, _ in timers.pending)
    wall.now += 3600
    flush(svc, timers)
    assert svc.foco.estado()["activo"] is False
    assert [m["title"] for _, m in sender.sent] == ["Mientras estabas en foco terminaron 1"]


def test_foco_vencido_mientras_estaba_apagado_sale_al_revisar(tmp_path, sender, wall):
    store = FocoStore(tmp_path)
    store.poner(True, hasta=wall.now - 10)
    store.retener({"session_id": SID, "name": "Uno"})
    svc = PushService(tmp_path, sender=sender, clock=Clock(), wall=wall, call_later=Timers())
    svc.store.upsert({"endpoint": APPLE, "keys": KEYS, "device": "iPhone", "prefs": {}, "politica": 3})
    asyncio.run(svc.revisar_foco())
    assert svc.foco.estado()["activo"] is False
    assert len(sender.sent) == 1


def test_el_foco_sobrevive_a_un_reinicio(tmp_path, wall):
    FocoStore(tmp_path).poner(True, hasta=wall.now + 60)
    estado = FocoStore(tmp_path).estado()
    assert estado["activo"] is True and estado["hasta"] == int(wall.now + 60)


def test_foco_roto_en_disco_arranca_apagado(tmp_path):
    (tmp_path / "avisos_foco.json").write_text("[1,2")
    assert FocoStore(tmp_path).estado()["activo"] is False


def test_hasta_desde_hora_toma_la_proxima_vez_que_llega_esa_hora():
    import datetime as dt
    base = dt.datetime(2026, 12, 16, 15, 0).timestamp()
    assert hasta_desde_hora("17:30", base) == dt.datetime(2026, 12, 16, 17, 30).timestamp()
    assert hasta_desde_hora("09:00", base) == dt.datetime(2026, 12, 17, 9, 0).timestamp()
    with pytest.raises(ValueError):
        hasta_desde_hora("25:00", base)


def test_prefs_por_defecto_solo_lo_que_bloquea_y_terminó():
    p = Prefs().model_dump()
    assert p["asks"] and p["blocked"] and p["done"] and p["trabada"] and p["mrs"]
    # Un pedido de una sesión (abrir o cerrar pestaña, tarjeta, mensaje) la deja esperando: suena.
    assert p["pestana"] is True
    assert p["terminal"] is False and p["mrsinfo"] is False


def test_pedido_de_pestana_sin_pref_hace_push(svc_t, sender):
    svc, _ = svc_t
    asyncio.run(svc.dispatch_pestana("p1", "api-pagos pide abrir una pestaña", "Abrir", session_id=""))
    assert len(sender.sent) == 1


def test_terminal_sin_pref_va_solo_a_la_lista(svc_t, sender):
    svc, _ = svc_t
    asyncio.run(svc.dispatch_terminal("Salida", "algo", "t1"))
    assert sender.sent == []
    assert svc.avisos.items[-1]["kind"] == "terminal"
    svc.store.subs[0]["prefs"]["terminal"] = True
    asyncio.run(svc.dispatch_terminal("Salida", "algo", "t2"))
    assert len(sender.sent) == 1


def test_problema_reportado_sigue_sonando_aunque_la_terminal_vaya_a_la_lista(svc_t, sender):
    svc, _ = svc_t
    asyncio.run(svc.dispatch_problema("Uno", "error", "falla", "pr1"))
    assert len(sender.sent) == 1


def test_mr_no_urgente_va_solo_a_la_lista(svc_t, sender):
    svc, _ = svc_t
    asyncio.run(svc.dispatch_mr("Lucía aprobó tu MR", "repo !1", "1:1", urgente=False))
    assert sender.sent == []
    assert svc.avisos.items[-1]["kind"] == "mr"
    asyncio.run(svc.dispatch_mr("Falló el pipeline", "repo !1", "1:1"))
    assert len(sender.sent) == 1


def test_suscripciones_viejas_pasan_a_la_politica_nueva(tmp_path):
    viejo = {"subs": [{"endpoint": APPLE, "keys": KEYS, "device": "a",
                       "prefs": {"asks": True, "pestana": True, "horas": True, "mrs": True}}]}
    (tmp_path / "push.json").write_text(json.dumps(viejo))
    store = PushStore(tmp_path)
    prefs = store.subs[0]["prefs"]
    assert prefs["horas"] is False and prefs["terminal"] is False
    assert prefs["mrsinfo"] is False and prefs["asks"] is True and prefs["mrs"] is True
    assert prefs["pestana"] is True
    assert store.subs[0]["politica"] == 3
    # Una vez migrada, lo que Ando apague se respeta.
    store.subs[0]["prefs"]["horas"] = True
    store.subs[0]["prefs"]["pestana"] = False
    store._save()
    again = PushStore(tmp_path).subs[0]["prefs"]
    assert again["horas"] is True and again["pestana"] is False


def test_politica_2_prende_una_vez_los_pedidos_de_pestana(tmp_path):
    v2 = {"subs": [{"endpoint": APPLE, "keys": KEYS, "device": "a", "politica": 2,
                    "prefs": {"asks": True, "pestana": False, "horas": True, "terminal": False}}]}
    (tmp_path / "push.json").write_text(json.dumps(v2))
    store = PushStore(tmp_path)
    prefs = store.subs[0]["prefs"]
    assert prefs["pestana"] is True and prefs["horas"] is True and prefs["terminal"] is False
    assert store.subs[0]["politica"] == 3
    store.subs[0]["prefs"]["pestana"] = False
    store._save()
    assert PushStore(tmp_path).subs[0]["prefs"]["pestana"] is False


def test_los_titulos_nuevos_salen_en_ingles():
    from orquestador.push import traducir_aviso
    assert traducir_aviso("Terminaron 3 sesiones", "en") == "3 sessions finished"
    assert traducir_aviso("Mientras estabas en foco terminaron 2", "en") == "2 finished while you were in focus mode"


def test_un_terminó_despues_de_la_hora_de_fin_ya_no_se_retiene(tmp_path, sender, wall):
    FocoStore(tmp_path).poner(True, hasta=wall.now - 5)
    timers = Timers()
    svc = PushService(tmp_path, sender=sender, clock=Clock(), wall=wall, call_later=timers)
    svc.store.upsert({"endpoint": APPLE, "keys": KEYS, "device": "iPhone", "prefs": {}, "politica": 3})
    asyncio.run(svc.dispatch(done()))
    assert svc.foco.estado()["activo"] is False
    assert svc.avisos.items[-1]["motivo"] != "en foco"


def test_un_te_pregunta_saca_del_grupo_el_terminó_viejo_de_esa_sesion(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch({"kind": "asks", "session_id": SID, "name": "Uno", "pending": "¿Sigo?"}))
    flush(svc, timers)
    assert [m["title"] for _, m in sender.sent] == ["Uno te pregunta"]


def test_el_grupo_descarta_sesiones_que_volvieron_a_trabajar(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    svc._latest_board = {"workspaces": [{"label": "W", "tabs": [{"label": "Uno", "agents": [
        {"pane_id": "p1", "session_id": SID, "status": "working", "asks_user": False}]}]}]}
    flush(svc, timers)
    assert sender.sent == []


def test_la_misma_sesion_dos_veces_cuenta_una_sola(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done()))
    flush(svc, timers)
    assert [m["title"] for _, m in sender.sent] == ["Uno terminó"]


def test_resumen_del_foco_cuenta_sesiones_y_queda_para_la_app(svc_t, sender):
    svc, _ = svc_t
    svc.poner_foco(True)
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done(SID2, "Dos")))
    svc.presencia.connect("dev12345")
    svc.presencia.report("dev12345", True)
    assert asyncio.run(svc.salir_foco()) == {"n": 2, "nombres": ["Uno", "Dos"]}
    assert svc.foco.estado()["resumen"] == {"n": 2, "nombres": ["Uno", "Dos"]}
    svc.foco.descartar_resumen()
    assert svc.foco.estado()["resumen"] is None


def test_hora_de_fin_con_la_zona_del_navegador():
    base = 1_800_000_000.0  # 2027-01-15 08:00 UTC
    # Navegador en UTC-3: las 06:00 locales son las 09:00 UTC de ese mismo día.
    assert hasta_desde_hora("06:00", base, tz_min=-180) == base + 3600


def test_el_resumen_guardado_sobrevive_a_un_reinicio(tmp_path):
    FocoStore(tmp_path).guardar_resumen({"n": 1, "nombres": ["Uno"]})
    assert FocoStore(tmp_path).estado()["resumen"] == {"n": 1, "nombres": ["Uno"]}


def test_sacado_del_grupo_deja_de_decir_agrupado(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch({"kind": "asks", "session_id": SID, "name": "Uno", "pending": "¿Sigo?"}))
    flush(svc, timers)
    hecho = next(e for e in svc.avisos.items if e["kind"] == "done")
    assert hecho["motivo"] == "siguió" and hecho["entregado"] is False


def test_descartados_por_volver_a_trabajar_no_quedan_entregados(svc_t, sender):
    svc, timers = svc_t
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.dispatch(done(SID2, "Dos")))
    svc._latest_board = {"workspaces": [{"label": "W", "tabs": [{"label": "Uno", "agents": [
        {"pane_id": "p1", "session_id": SID, "status": "working", "asks_user": False}]}]}]}
    flush(svc, timers)
    por_sid = {e["session_id"]: e for e in svc.avisos.items}
    assert por_sid[SID]["entregado"] is False and por_sid[SID]["motivo"] == "siguió"
    assert por_sid[SID2]["entregado"] is True


def test_resumen_del_foco_queda_aunque_no_llegue_el_push(svc_t, sender):
    svc, _ = svc_t
    svc.store.subs[0]["prefs"]["done"] = False
    svc.poner_foco(True)
    asyncio.run(svc.dispatch(done()))
    asyncio.run(svc.salir_foco())
    assert sender.sent == []
    assert svc.foco.estado()["resumen"] == {"n": 1, "nombres": ["Uno"]}
