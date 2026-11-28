"""Vigilar pipelines de las sesiones: modo rápido acotado, fin de pipeline, pedido por falla y solo lectura."""
import pytest

from orquestador.mrs import Gitlab, MrsService
from orquestador.vigilancia import (INTERVALO_RAPIDO, MAX_VIGILADOS, TOPE_RAPIDO, VigilanciaPipelines,
                                    es_comando_de_push)

from test_mrs import FakeGit, _ajustes_mrs, mr, repo, run  # noqa: F401
from test_mrs_a_sesion import Enviados, GlabConLogs
from test_mrs_pedir_sesion import _agente, _board

SID = "11111111-1111-4111-8111-111111111111"
OTRA = "22222222-2222-4222-8222-222222222222"


class Reloj:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class Mundo:
    def __init__(self):
        self.terminados = []
        self.fallos = []

    async def al_terminar(self, ref, resultado):
        self.terminados.append((ref, resultado))

    async def al_fallo(self, info):
        self.fallos.append(info)


@pytest.fixture
def g():
    glab = GlabConLogs()
    glab.mine = [mr(7, 1, pipe_status="success", pipe_id=500)]
    glab.jobs = [{"id": 902, "name": "e2e", "stage": "test", "status": "failed", "allow_failure": True},
                 {"id": 901, "name": "unit", "stage": "test", "status": "failed",
                  "web_url": "https://gitlab.com/grupo/repo7/-/jobs/901"},
                 {"id": 900, "name": "lint", "stage": "build", "status": "success"}]
    glab.trace = b"paso 1\nFAILED test_x\nAssertionError: 1 != 2\n"
    return glab


@pytest.fixture
def armado(g, tmp_path, repo):
    reloj = Reloj()
    mundo = Mundo()
    s = MrsService(tmp_path, gitlab=Gitlab(runner=g), local=FakeGit(repo), repos_fijos=lambda: [repo],
                   ajustes=_ajustes_mrs(), clock=reloj)
    s.board = lambda: _board(_agente(SID, "w1:p4", "idle"))
    s.enviar_origen = Enviados()

    async def sesiones():
        return {SID: "7:1"}

    s.sesiones = sesiones
    v = VigilanciaPipelines(s, al_terminar=mundo.al_terminar, al_fallo=mundo.al_fallo, clock=reloj)
    run(s.refresh())
    return s, v, mundo, reloj, g


def _pipe(g, estado, pid=500, iid=1):
    m = next(x for x in g.mine if x["iid"] == iid)
    m["head_pipeline"] = {"id": pid, "status": estado, "web_url": "https://gitlab.com/p/-/pipelines/1"}


def test_comandos_que_marcan():
    for cmd in ("git push", "git push -u origin feature/x", "  git push --force-with-lease", "glab mr create --fill",
                "git -C /repo push", "cd repo && git push", "git add . ; git push origin x", "git -c x=y push",
                "make test || git push"):
        assert es_comando_de_push(cmd), cmd
    for cmd in ("git status", "echo git push", "git pushx", "glab mr list", "", None, "gitpush",
                "cd repo && echo git push", "git log | grep push"):
        assert not es_comando_de_push(cmd), cmd


def test_push_marca_el_mr_de_la_sesion_y_entra_en_modo_rapido(armado):
    s, v, _, _, g = armado
    assert v.intervalo(150.0) == 150.0
    _pipe(g, "running", 501)
    assert v.vigilar_sesion(SID) is True
    assert v.intervalo(150.0) == INTERVALO_RAPIDO
    run(s.refresh())
    assert v.vigilados() == ["7:1"]
    assert v.intervalo(600.0) == INTERVALO_RAPIDO


def test_sin_vigilados_la_espera_es_la_normal(armado):
    _, v, _, _, _ = armado
    assert v.intervalo(150.0) == 150.0 and v.intervalo(600.0) == 600.0


def test_a_los_45_minutos_vuelve_a_lo_normal(armado):
    s, v, _, reloj, g = armado
    _pipe(g, "running", 501)
    v.vigilar_sesion(SID)
    run(s.refresh())
    reloj.t += TOPE_RAPIDO + 1
    run(v.vuelta_rapida())
    assert v.vigilados() == [] and v.intervalo(150.0) == 150.0


def test_nunca_mas_de_tres(armado):
    s, v, _, _, g = armado
    g.mine = [mr(7, i, pipe_status="running", pipe_id=600 + i) for i in range(1, 6)]
    sids = {f"{i}" * 8 + "-1111-4111-8111-111111111111": f"7:{i}" for i in range(1, 6)}

    async def sesiones():
        return sids

    s.sesiones = sesiones
    for sid in sids:
        v.vigilar_sesion(sid)
        run(s.refresh())
    assert len(v.vigilados()) == MAX_VIGILADOS
    assert "7:5" in v.vigilados() and "7:1" not in v.vigilados()


def test_la_vuelta_rapida_solo_pide_los_vigilados_y_avisa_el_fin(armado):
    s, v, mundo, _, g = armado
    _pipe(g, "running", 501)
    v.vigilar_sesion(SID)
    run(s.refresh())
    g.calls.clear()
    _pipe(g, "success", 501)
    run(v.vuelta_rapida())
    assert [c["path"] for c in g.calls] == ["projects/7/merge_requests/1"]
    assert mundo.terminados == [("7:1", "ok")] and v.vigilados() == []
    assert s.item(7, 1)["pipeline"]["estado"] == "ok"


def test_el_pipeline_viejo_terminado_no_cuenta_como_fin(armado):
    s, v, mundo, _, g = armado
    v.vigilar_sesion(SID)
    run(s.refresh())
    assert v.vigilados() == ["7:1"] and mundo.terminados == []
    _pipe(g, "failed", 502)
    run(v.vuelta_rapida())
    assert mundo.terminados == [("7:1", "fallo")]


def test_falla_arma_un_solo_pedido_con_el_job_que_no_puede_fallar(armado):
    s, v, mundo, _, g = armado
    _pipe(g, "running", 501)
    v.vigilar_sesion(SID)
    run(s.refresh())
    _pipe(g, "failed", 501)
    run(v.vuelta_rapida())
    run(s.refresh())
    run(v.vuelta_rapida())
    [info] = mundo.fallos
    assert info["ref"] == "7:1" and info["pipeline_id"] == 501 and info["session_id"] == SID
    assert info["job"] == {"id": 901, "nombre": "unit", "etapa": "test",
                           "url": "https://gitlab.com/grupo/repo7/-/jobs/901"}
    assert info["mas"] == 0 and "AssertionError" in info["log"] and info["pane_id"] == "w1:p4"
    assert info["auto"] is False, "«Mandar solo» no se prende solo"


def test_falla_de_un_pipeline_que_no_se_vio_correr_no_arma_pedido(armado):
    s, v, mundo, _, g = armado
    _pipe(g, "failed", 777)
    run(s.refresh())
    assert mundo.fallos == []


def test_ajuste_apagado_sin_modo_rapido_ni_pedidos(armado):
    s, v, mundo, _, g = armado
    v.poner_activo(False)
    _pipe(g, "running", 501)
    assert v.vigilar_sesion(SID) is False
    run(s.refresh())
    assert v.intervalo(150.0) == 150.0 and v.vigilados() == []
    _pipe(g, "failed", 501)
    run(s.refresh())
    assert mundo.fallos == []
    assert s.estado["vigilar"] is False


def test_ajustes_persisten(armado, tmp_path, g, repo):
    s, v, _, _, _ = armado
    v.poner_activo(False)
    v.poner_auto_mandar("7:1", True)
    otro = MrsService(tmp_path, gitlab=Gitlab(runner=g), local=FakeGit(repo), ajustes=_ajustes_mrs())
    v2 = VigilanciaPipelines(otro)
    assert v2.activo is False and v2.auto_mandar("7:1") is True and v2.auto_mandar("7:2") is False


def test_mandar_con_la_sesion_trabajando_queda_para_el_stop(armado):
    s, v, _, _, g = armado
    _pipe(g, "failed", 501)
    run(s.refresh())
    s.board = lambda: _board(_agente(SID, "w1:p4", "working"))
    out = run(v.mandar(7, 1, 901, SID))
    assert out == {"ok": True, "pendiente": True} and s.enviar_origen.items == []
    s.board = lambda: _board(_agente(SID, "w1:p4", "done"))
    run(v.al_stop(SID))
    [(pane, texto, _ident, origen)] = s.enviar_origen.items
    assert pane == "w1:p4" and origen == "mr-job" and "unit" in texto
    run(v.al_stop(SID))
    assert len(s.enviar_origen.items) == 1


def test_mandar_deja_constancia_de_a_quien_y_cuando(armado):
    s, v, _, _, g = armado
    _pipe(g, "failed", 501)
    run(s.refresh())
    run(v.mandar(7, 1, 901, SID))
    marca = s.estado["mandados"]["7:1:901"]
    assert marca["a"] and marca["ts"] > 0


def test_la_vigilancia_nunca_escribe_en_gitlab(armado):
    s, v, mundo, reloj, g = armado
    _pipe(g, "running", 501)
    v.vigilar_sesion(SID)
    run(s.refresh())
    run(v.vuelta_rapida())
    _pipe(g, "failed", 501)
    run(v.vuelta_rapida())
    run(s.refresh())
    reloj.t += TOPE_RAPIDO + 1
    run(v.vuelta_rapida())
    assert mundo.fallos and g.writes() == []
    assert {c["method"] for c in g.calls} == {"GET"}


from test_mrs import claude, glab, mclient, svc  # noqa: F401,E402


def test_api_ajustes_de_vigilancia(mclient, glab, svc):
    lista = mclient.get("/api/mrs").json()
    assert lista["vigilar"] is True and lista["vigilados"] == [] and lista["auto_mandar"] == []
    r = mclient.post("/api/mrs/vigilar", json={"activo": False})
    assert r.status_code == 200 and r.json() == {"vigilar": False}
    assert svc.estado["vigilar"] is False
    assert mclient.post("/api/mrs/vigilar", json={"activo": "no"}).status_code == 422
    r = mclient.post("/api/mrs/7/1/auto-mandar", json={"activo": True})
    assert r.status_code == 200 and r.json() == {"auto_mandar": True}
    assert mclient.get("/api/mrs").json()["auto_mandar"] == ["7:1"]
    assert mclient.post("/api/mrs/7/1/auto-mandar", json={"activo": False}).json() == {"auto_mandar": False}
    assert mclient.post("/api/mrs/7/99/auto-mandar", json={"activo": True}).status_code == 404
    assert glab.writes() == []
