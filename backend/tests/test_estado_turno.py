"""Fin de turno del hilo principal: agentes de fondo e interrupciones no lo confunden."""

import pytest
from orquestador.estado_sesiones import EstadoSesiones
from orquestador.ganchos.mensaje import Ids, MensajeGancho

IDS = Ids("g1:p1", None, None, None, "s1")
PANE = "g1:p1"
FIN = 'Listo.\n\n```estado\n{"hizo": "Cambié X"}\n```'


class Reloj:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


class Programador:
    def __init__(self):
        self.pendientes = []

    def __call__(self, demora, cb):
        h = _Handle(cb)
        self.pendientes.append(h)
        return h

    def activos(self):
        return [h for h in self.pendientes if not h.cancelado]


class _Handle:
    def __init__(self, cb):
        self.cb, self.cancelado = cb, False

    def cancel(self):
        self.cancelado = True


def ev(evento, tid=None, agente=None, **datos):
    if tid:
        datos.update(tool_use_id=tid, tool_name="Bash")
    if agente:
        datos["agent_id"] = agente
    return MensajeGancho(evento, "global", IDS, datos)


@pytest.fixture
def ctx():
    r, p = Reloj(), Programador()
    e = EstadoSesiones(clock=r, programar=p, hook_instalado=lambda: True)
    avisos = []
    e.observadores.append(lambda pane, evento: avisos.append(evento))
    return e, r, p, avisos


def mandar(e, r, *msgs):
    for m in msgs:
        r.t += 2
        e.recibir(m, PANE)


def estado(e):
    return e.estado_de(PANE).estado


def turno_con_agente_de_fondo(e, r):
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"), ev("PostToolUse", "t0"),
           ev("PreToolUse", "a1", agente="ag1"), ev("Stop", last_assistant_message=FIN))


def test_herramientas_de_subagente_tras_el_stop_no_vuelven_a_trabajando(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    assert estado(e) == "done"
    mandar(e, r, ev("PostToolUse", "a1", agente="ag1"), ev("PreToolUse", "a2", agente="ag2"),
           ev("PostToolUseFailure", "a2", agente="ag2"))
    assert estado(e) == "done"


def test_subagente_no_cancela_la_espera_del_stop(ctx):
    e, r, p, avisos = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"), ev("Stop", last_assistant_message="Listo."))
    assert len(p.activos()) == 1
    mandar(e, r, ev("PreToolUse", "a1", agente="ag1"))
    assert len(p.activos()) == 1
    p.activos()[0].cb()
    assert estado(e) == "done"


def test_permiso_de_subagente_bloquea_y_vuelve_al_estado_previo(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PermissionRequest", "a3", agente="ag1"))
    assert estado(e) == "blocked"
    mandar(e, r, ev("PreToolUse", "a4", agente="ag2"))
    assert estado(e) == "blocked"
    mandar(e, r, ev("PostToolUse", "a3", agente="ag1"))
    assert estado(e) == "done"


def test_turno_nuevo_del_hilo_principal_vuelve_a_trabajando(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PreToolUse", "t9"))
    assert estado(e) == "working"


def test_subagente_durante_el_turno_sigue_trabajando(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0", tool_name="Agent"), ev("PreToolUse", "a1", agente="ag1"),
           ev("PostToolUse", "a1", agente="ag1"))
    assert estado(e) == "working"


def test_interrupcion_de_herramienta_del_hilo_principal_termina_el_turno(ctx):
    e, r, _, avisos = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"))
    mandar(e, r, ev("PostToolUseFailure", "t0", is_interrupt=True))
    assert estado(e) == "idle"
    mandar(e, r, ev("UserPromptSubmit"))
    assert estado(e) == "working"


def test_interrupcion_vieja_no_pisa_un_turno_nuevo(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"))
    e.interrumpir(PANE)
    mandar(e, r, ev("UserPromptSubmit"))
    mandar(e, r, ev("PostToolUseFailure", "t0", is_interrupt=True))
    assert estado(e) == "working"


def test_interrupcion_de_subagente_no_termina_el_turno(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0", tool_name="Agent"), ev("PreToolUse", "a1", agente="ag1"))
    mandar(e, r, ev("PostToolUseFailure", "a1", agente="ag1", is_interrupt=True))
    assert estado(e) == "working"


def test_frenar_termina_el_turno_y_avisa(ctx):
    e, r, _, avisos = ctx
    mandar(e, r, ev("UserPromptSubmit"))
    assert e.interrumpir(PANE) is True
    assert estado(e) == "idle"
    assert avisos[-1] == "Interrupcion"


def test_frenar_y_post_tardio_de_la_herramienta_cortada_no_vuelve_a_trabajando(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"))
    e.interrumpir(PANE)
    mandar(e, r, ev("PostToolUseFailure", "t0", is_interrupt=True))
    assert estado(e) == "idle"
    mandar(e, r, ev("PostToolUse", "t0"))
    assert estado(e) == "idle"


def test_frenar_cancela_la_espera_del_stop(ctx):
    e, r, p, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"), ev("Stop", last_assistant_message="Listo."))
    assert len(p.activos()) == 1
    e.interrumpir(PANE)
    assert p.activos() == []
    assert estado(e) == "idle"


def test_frenar_sin_registro_o_sin_turno_no_hace_nada(ctx):
    e, r, _, avisos = ctx
    assert e.interrumpir(PANE) is False
    mandar(e, r, ev("Stop", last_assistant_message=FIN))
    assert e.interrumpir(PANE) is False
    assert estado(e) == "done"


def test_stop_con_permiso_de_subagente_pendiente_sigue_bloqueado(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t0"), ev("PostToolUse", "t0"),
           ev("PermissionRequest", "a1", agente="ag1"))
    assert estado(e) == "blocked"
    mandar(e, r, ev("Stop", last_assistant_message=FIN))
    assert estado(e) == "blocked"
    mandar(e, r, ev("PostToolUse", "a1", agente="ag1"))
    assert estado(e) == "done"


# ---------- bloqueos de subagentes como conjunto ----------

def test_dos_subagentes_piden_permiso_y_sigue_uno_sigue_bloqueado(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PermissionRequest", "a3", agente="ag1"), ev("PermissionRequest", "a4", agente="ag2"))
    mandar(e, r, ev("PostToolUse", "a3", agente="ag1"))
    assert estado(e) == "blocked"
    mandar(e, r, ev("PreToolUse", "a5", agente="ag2"))
    assert estado(e) == "done"


def test_permiso_de_subagente_no_lo_borra_el_principal(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PermissionRequest", "a1", agente="ag1"))
    mandar(e, r, ev("PreToolUse", "t1"), ev("PostToolUse", "t1"), ev("Stop", last_assistant_message=FIN))
    assert estado(e) == "blocked"
    mandar(e, r, ev("PostToolUse", "a1", agente="ag1"))
    assert estado(e) == "done"


def test_permiso_del_principal_no_lo_suelta_un_subagente(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PreToolUse", "t1"), ev("PermissionRequest", "t1"))
    mandar(e, r, ev("PreToolUse", "a1", agente="ag1"), ev("PostToolUse", "a1", agente="ag1"))
    assert estado(e) == "blocked"


def test_subagent_stop_suelta_un_permiso_rechazado(ctx):
    e, r, _, _ = ctx
    mandar(e, r, ev("UserPromptSubmit"), ev("PermissionRequest", "a1", agente="ag1"))
    mandar(e, r, ev("SubagentStop", agente="ag1"), ev("Stop", last_assistant_message=FIN))
    assert estado(e) == "done"


def test_subagent_stop_de_otro_agente_no_suelta(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PermissionRequest", "a1", agente="ag1"), ev("SubagentStop", agente="ag2"))
    assert estado(e) == "blocked"


def test_notificacion_de_subagente_no_suelta_el_permiso(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PermissionRequest", "a1", agente="ag1"),
           ev("Notification", agente="ag1", notification_type="permission_prompt"))
    assert estado(e) == "blocked"


@pytest.mark.parametrize("evento,final", [("UserPromptSubmit", "working"), ("SessionStart", "idle")])
def test_turno_nuevo_vacia_los_permisos_de_subagentes(ctx, evento, final):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    mandar(e, r, ev("PermissionRequest", "a1", agente="ag1"), ev(evento))
    assert estado(e) == final


def test_permisos_sin_tool_use_id_de_agentes_distintos_no_se_deduplican(ctx):
    e, r, _, _ = ctx
    turno_con_agente_de_fondo(e, r)
    e.recibir(ev("PermissionRequest", agente="ag1"), PANE)
    e.recibir(ev("PermissionRequest", agente="ag2"), PANE)
    mandar(e, r, ev("PreToolUse", "a9", agente="ag1"))
    assert estado(e) == "blocked"
