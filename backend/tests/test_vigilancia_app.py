"""Vigilancia de pipelines en la app: el push de una sesión, y la falla que va sola a la sesión con un solo aviso."""
import asyncio
from types import SimpleNamespace

from test_pedidos_pestana import apagada_app, enchufe, sender, wall  # noqa: F401

SID = "11111111-1111-4111-8111-111111111111"
OTRA = "22222222-2222-4222-8222-222222222222"


def _msg(cmd, sid=SID):
    return SimpleNamespace(datos={"tool_name": "Bash", "tool_input": {"command": cmd}}, ids=SimpleNamespace(claude=sid))


def test_un_push_de_la_sesion_la_pone_en_vigilancia(apagada_app):
    _, app, _, _, _ = apagada_app
    v = app.state.vigilancia
    app.state.vigilar_si_empujo(_msg("git status"))
    assert not v.rapido()
    app.state.vigilar_si_empujo(_msg("git push -u origin feature/x"))
    assert v.rapido() and v.intervalo(150.0) == 60.0
    app.state.vigilar_si_empujo(_msg("git push", sid=None))


def test_falla_un_solo_aviso(apagada_app, monkeypatch):
    from orquestador.mrs import Evento
    _, app, push, _, _ = apagada_app
    mrs = app.state.mrs
    llamados = {"mr": [], "pestana": [], "terminal": [], "job": []}

    async def dispatch_mr(t, c, ref, urgente=True):
        llamados["mr"].append((t, c, ref))
        return 1

    async def dispatch_pestana(*a, **k):
        llamados["pestana"].append(a)
        return 1

    async def dispatch_terminal(*a, **k):
        llamados["terminal"].append(a)
        return 1

    async def destinos(pid, iid):
        return {"sugerida": SID, "sesiones": [{"session_id": SID, "nombre": "Uno", "status": "idle"}]}

    async def primer_job_fallido(pid, pipeline_id):
        return {"id": 901, "name": "unit"}

    async def mandar_job(pid, iid, job_id, session_id):
        llamados["job"].append((pid, iid, job_id, session_id))
        return {"ok": True}

    monkeypatch.setattr(push, "dispatch_mr", dispatch_mr)
    monkeypatch.setattr(push, "dispatch_pestana", dispatch_pestana)
    monkeypatch.setattr(push, "dispatch_terminal", dispatch_terminal)
    monkeypatch.setattr(mrs, "destinos", destinos)
    monkeypatch.setattr(mrs, "primer_job_fallido", primer_job_fallido)
    monkeypatch.setattr(mrs, "mandar_job", mandar_job)
    ev = Evento("pipeline", "7:1", "Falló el pipeline de tu MR", "repo7 !1 · Arreglar login", "autor",
                {"pipeline_id": 501})
    asyncio.run(mrs.avisar(ev))
    assert llamados["job"] == [(7, 1, 901, SID)]
    assert len(llamados["mr"]) == 1 and llamados["mr"][0][1].endswith(" — se lo pasé a Uno")
    assert llamados["pestana"] == [] and llamados["terminal"] == []
    assert not app.state.pedidos_pestana.listar_pendientes()
