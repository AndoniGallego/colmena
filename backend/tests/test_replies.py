import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from orquestador.enchufe import FakeTerminales
from orquestador.replies import ReplyTracker
from orquestador.state import StateStore
from terminales_support import aplicar_snapshot

from conftest import SID, make_snapshot
from test_board import _append_assistant


@pytest.fixture
def enchufe():
    return FakeTerminales.desde_snapshot(make_snapshot(), poll=0.01)


def board_with(status, sid=SID):
    return {"workspaces": [{"tabs": [{"agents": [{"session_id": sid, "status": status}]}]}]}


class Clock:
    def __init__(self):
        self.now = datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.now


def tracker(tmp_path):
    clock = Clock()
    return ReplyTracker(StateStore(tmp_path), clock), clock


def test_working_to_idle_marks_unread(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_with("working"), board_with("idle"))
    assert t.is_unread(SID)


def test_other_transitions_do_not_mark(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(None, board_with("idle"))
    t.observe(board_with("idle"), board_with("working"))
    t.observe(board_with("blocked"), board_with("idle"))
    assert not t.is_unread(SID)


def test_seen_clears_and_new_reply_marks_again(tmp_path):
    t, clock = tracker(tmp_path)
    t.observe(board_with("working"), board_with("done"))
    clock.now += timedelta(seconds=5)
    t.mark_seen(SID)
    assert not t.is_unread(SID)
    clock.now += timedelta(seconds=5)
    t.observe(board_with("working"), board_with("idle"))
    assert t.is_unread(SID)


def test_persists_across_restart(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_with("working"), board_with("idle"))
    t.state.flush()  # el cierre de la app vacía el guardado diferido
    again = ReplyTracker(StateStore(tmp_path))
    assert again.is_unread(SID)


def test_prunes_sessions_gone_for_a_week(tmp_path):
    t, clock = tracker(tmp_path)
    t.observe(board_with("working"), board_with("idle"))
    clock.now += timedelta(days=8)
    t.observe(board_with("idle", "otra"), board_with("idle", "otra"))
    assert SID not in t.entries


def flip(enchufe, status):
    snap = make_snapshot(status)
    snap["agents"][0]["agent_status"] = status
    snap["workspaces"][1]["agent_status"] = status
    aplicar_snapshot(enchufe, snap)


def agent_of(board):
    return next(a for w in board["workspaces"] for t in w["tabs"] for a in t["agents"] if a["session_id"] == SID)


def test_api_flow(authed, app, enchufe, projects):
    hub = app.state.hub
    _append_assistant(projects, 'Listo.\n```estado\n{"hizo": "Arreglé el parser"}\n```')
    flip(enchufe, "working")
    asyncio.run(hub.refresh())
    flip(enchufe, "idle")
    asyncio.run(hub.refresh())
    assert agent_of(authed.get("/api/board").json())["termino"] is True
    assert authed.post(f"/api/sessions/{SID}/seen").status_code == 204
    assert agent_of(authed.get("/api/board").json())["termino"] is False


def test_seen_broadcasts_fresh_board(authed, app, enchufe, projects):
    hub = app.state.hub
    _append_assistant(projects, 'Listo.\n```estado\n{"hizo": "Arreglé el parser"}\n```')
    flip(enchufe, "working")
    asyncio.run(hub.refresh())
    flip(enchufe, "idle")
    asyncio.run(hub.refresh())
    queue = asyncio.Queue(maxsize=8)
    hub.subscribers.add(queue)
    authed.post(f"/api/sessions/{SID}/seen")
    assert agent_of(queue.get_nowait())["termino"] is False


def test_seen_requires_auth(client):
    assert client.post(f"/api/sessions/{SID}/seen").status_code == 401


def test_seen_invalid_id(authed):
    assert authed.post("/api/sessions/a.b/seen").status_code == 400


def test_seen_outside_board(authed):
    assert authed.post("/api/sessions/99999999-2222-3333-4444-555555555555/seen").status_code == 404


def board_cierre(status, estado=None, asks=False, sid=SID):
    agent = {"session_id": sid, "status": status, "asks_user": asks, "estado": estado}
    return {"workspaces": [{"tabs": [{"agents": [agent]}]}]}


def ag0(board):
    return board["workspaces"][0]["tabs"][0]["agents"][0]


def test_termino_solo_si_cerro_con_estado_sin_pide(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_cierre("working"), board_cierre("idle", {"hizo": "Listo"}))
    assert ag0(t.annotate(board_cierre("idle", {"hizo": "Listo"})))["termino"] is True
    assert ag0(t.annotate(board_cierre("idle", {"hizo": "Listo", "falta": "tests"})))["termino"] is True
    assert ag0(t.annotate(board_cierre("idle", {"pide": "¿mergeo?"})))["termino"] is False
    assert ag0(t.annotate(board_cierre("idle")))["termino"] is False
    assert ag0(t.annotate(board_cierre("done", {"hizo": "Listo"})))["termino"] is True


def test_termino_se_apaga_al_mirarlo(tmp_path):
    t, clock = tracker(tmp_path)
    t.observe(board_cierre("working"), board_cierre("done", {"hizo": "Listo"}))
    clock.now += timedelta(seconds=5)
    t.mark_seen(SID)
    assert ag0(t.annotate(board_cierre("idle", {"hizo": "Listo"})))["termino"] is False


def test_termino_no_si_trabaja_o_pregunta(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_cierre("working"), board_cierre("idle", {"hizo": "Listo"}))
    assert ag0(t.annotate(board_cierre("working", {"hizo": "Listo"})))["termino"] is False
    assert ag0(t.annotate(board_cierre("idle", {"hizo": "Listo"}, asks=True)))["termino"] is False


def test_termino_no_si_sus_abejas_siguen_trabajando(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_cierre("working"), board_cierre("idle", {"hizo": "Listo"}))
    for abejas in ({"fondo": [{"id": "f", "tipo": "cursor", "texto": "x", "desde": 1}]}, {"subagentes_trabajando": 1},
                   {"trabajadores": [{"id": "t", "estado": "corriendo"}]}):
        b = board_cierre("idle", {"hizo": "Listo"})
        ag0(b).update(abejas)
        assert ag0(t.annotate(b))["termino"] is False, abejas


def test_sin_marcas_viejas_unread_ni_pendiente(tmp_path):
    t, _ = tracker(tmp_path)
    t.observe(board_cierre("working"), board_cierre("idle", {"hizo": "Listo"}))
    a = ag0(t.annotate(board_cierre("idle", {"hizo": "Listo"})))
    assert "unread" not in a and "pendiente" not in a
