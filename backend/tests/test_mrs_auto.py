"""Despachador automático: la novedad de un MR propio va sola a su sesión, con tope, pausa y diferido."""
import asyncio

import pytest

from orquestador.mrs import Evento, GitlabError, MENSAJE_CONFLICTO, SesionOcupada
from orquestador.mrs_auto import EnvioAutomatico

SID = "11111111-1111-4111-8111-111111111111"


def run(coro):
    return asyncio.run(coro)


class FakeMrs:
    def __init__(self):
        self.estado = {"pausas": {}, "auto_envios": {}}
        self.status = "idle"
        self.sugerida = SID
        self.abierta = True
        self.enviados = []
        self.job = {"id": 900}

    def _save(self):
        pass

    async def destinos(self, pid, iid):
        ses = [{"session_id": SID, "nombre": "Sesión X", "status": self.status, "asociada": True}] if self.abierta else []
        return {"sugerida": self.sugerida if self.abierta else None, "sesiones": ses}

    def _check(self):
        if not self.abierta:
            raise GitlabError(404, "Esa sesión ya no está abierta")
        if self.status != "idle":
            raise SesionOcupada(409, "La sesión está trabajando.")

    async def primer_job_fallido(self, pid, pipeline_id):
        return self.job

    async def mandar_job(self, pid, iid, job_id, sid):
        self._check()
        self.enviados.append(("job", pid, iid, job_id, sid))
        return {"ok": True}

    async def mandar_hilo(self, pid, iid, hilo, sid, desde_nota=0):
        self._check()
        self.enviados.append(("hilo", pid, iid, hilo, desde_nota, sid))
        return {"ok": True}

    async def mandar_conflicto(self, pid, iid, sid):
        self._check()
        self.enviados.append(("conflicto", pid, iid, sid))
        return {"ok": True}


class Reloj:
    def __init__(self):
        self.t = 1_000_000

    def __call__(self):
        return self.t


urgencias: list = []


@pytest.fixture
def mundo():
    m = FakeMrs()
    avisos, pedidos = [], []
    urgencias.clear()

    async def avisar_mr(titulo, cuerpo, ref, urgente=True):
        avisos.append((titulo, cuerpo, ref))
        urgencias.append(urgente)

    async def pedir_sesion(ref, mensaje):
        pedidos.append((ref, mensaje))
        return "pedido-1"

    reloj = Reloj()
    auto = EnvioAutomatico(m, avisar_mr=avisar_mr, pedir_sesion=pedir_sesion, clock=reloj)
    return auto, m, avisos, pedidos, reloj


def pipe(pid=777):
    return Evento("pipeline", "7:1", "Falló el pipeline", "repo7 !1: feat", "autor", {"pipeline_id": pid})


def hilo(hilos=None, bot=False):
    return Evento("comentario", "7:1", "Lucía comentó en tu MR", "!1: ojo", "autor",
                  {"hilos": hilos if hilos is not None else {"ab12cd34": 10}, "bot": bot})


def conflicto():
    return Evento("conflicto", "7:1", "Tu MR tiene conflictos", "repo7 !1: feat", "autor", {"target": "main"})


def test_pipeline_con_sesion_libre_manda_y_avisa(mundo):
    auto, m, avisos, _p, _r = mundo
    assert run(auto.manejar(pipe())) == "mandado"
    assert m.enviados == [("job", 7, 1, 900, SID)]
    assert avisos == [("Falló el pipeline", "repo7 !1: feat — se lo pasé a Sesión X", "7:1")]


def test_sesion_ocupada_difiere_y_manda_al_stop(mundo):
    auto, m, avisos, _p, _r = mundo
    m.status = "working"
    assert run(auto.manejar(pipe())) == "diferido"
    assert avisos[0][1] == "repo7 !1: feat — se lo paso a Sesión X cuando termine"
    assert m.enviados == []
    m.status = "idle"
    run(auto.al_stop(SID))
    run(auto.al_stop(SID))
    assert m.enviados == [("job", 7, 1, 900, SID)]


def test_diferidos_se_acumulan(mundo):
    auto, m, _a, _p, _r = mundo
    m.status = "blocked"
    run(auto.manejar(pipe()))
    run(auto.manejar(hilo()))
    assert len(auto.pendientes_de(SID)) == 2
    m.status = "idle"
    run(auto.al_stop(SID))
    assert [e[0] for e in m.enviados] == ["job", "hilo"]
    assert auto.pendientes_de(SID) == []


def test_diferido_sesion_cerrada(mundo):
    auto, m, _a, _p, _r = mundo
    m.status = "working"
    run(auto.manejar(pipe()))
    m.abierta = False
    run(auto.al_stop(SID))
    assert m.enviados == [] and auto.pendientes_de(SID) == []


def test_carrera_409_pasa_a_diferido(mundo):
    auto, m, avisos, _p, _r = mundo

    async def ocupada(*a, **k):
        raise SesionOcupada(409, "La sesión está trabajando.")

    m.mandar_conflicto = ocupada
    assert run(auto.manejar(conflicto())) == "diferido"
    assert avisos[0][1].endswith("cuando termine")


def test_tope_tres_cada_dos_horas(mundo):
    auto, m, avisos, _p, reloj = mundo
    for i in range(3):
        assert run(auto.manejar(pipe(700 + i))) == "mandado"
        reloj.t += 60
    assert run(auto.manejar(pipe(710))) == "tope"
    assert avisos[-1][1] == "repo7 !1: feat — no se lo mandé, ya van 3"
    assert run(auto.manejar(hilo())) == "mandado"
    reloj.t += 2 * 3600
    assert run(auto.manejar(pipe(711))) == "mandado"


def test_pausado_solo_avisa(mundo):
    auto, m, avisos, _p, _r = mundo
    m.estado["pausas"]["7:1"] = {"firma": "x", "desde": 1}
    assert run(auto.manejar(pipe())) == "pausado"
    assert m.enviados == []
    assert avisos == [("Falló el pipeline", "repo7 !1: feat", "7:1")]


def test_sin_sesion_pide_y_avisa(mundo):
    auto, m, avisos, pedidos, _r = mundo
    m.abierta = False
    assert run(auto.manejar(conflicto())) == "sin_sesion"
    assert pedidos[0] == ("7:1", MENSAJE_CONFLICTO.format(iid=1, target="main"))
    assert avisos[0][1] == "repo7 !1: feat — tocá para abrir una sesión en la rama"


def test_sin_sesion_y_sin_copia_local(mundo):
    auto, m, avisos, _p, _r = mundo
    m.abierta = False

    async def nada(ref, mensaje):
        return None

    auto.pedir_sesion = nada
    assert run(auto.manejar(pipe())) == "sin_sesion"
    assert avisos[0][1] == "repo7 !1: feat — no hay copia local de este repo"


def test_conflicto_manda(mundo):
    auto, m, _a, _p, _r = mundo
    assert run(auto.manejar(conflicto())) == "mandado"
    assert m.enviados == [("conflicto", 7, 1, SID)]


def test_hilo_manda_solo_lo_nuevo(mundo):
    auto, m, _a, _p, _r = mundo
    run(auto.manejar(hilo({"ab12cd34": 10, "ef56ab78": 0})))
    assert sorted(e[3:5] for e in m.enviados) == [("ab12cd34", 10), ("ef56ab78", 0)]


def test_comentario_sin_hilos_mandables_solo_avisa(mundo):
    auto, m, avisos, _p, _r = mundo
    assert run(auto.manejar(hilo({}))) == "aviso"
    assert m.enviados == [] and avisos == [("Lucía comentó en tu MR", "!1: ojo", "7:1")]


def test_bot_sin_envio_no_avisa(mundo):
    auto, m, avisos, _p, _r = mundo
    m.estado["pausas"]["7:1"] = {"firma": "x", "desde": 1}
    assert run(auto.manejar(hilo(bot=True))) == "pausado"
    assert avisos == []


def test_revisor_y_aprobacion_solo_avisan(mundo):
    auto, m, avisos, _p, _r = mundo
    rev = Evento("review", "8:2", "Lucía te pidió revisión", "repo8 !2: x", "revisor")
    apr = Evento("aprobacion", "7:1", "Lucía aprobó tu MR", "repo7 !1: x", "autor")
    assert run(auto.manejar(rev)) == "aviso"
    assert run(auto.manejar(apr)) == "aviso"
    assert m.enviados == [] and len(avisos) == 2


def test_pipeline_sin_job_fallido_solo_avisa(mundo):
    auto, m, avisos, _p, _r = mundo
    m.job = None
    assert run(auto.manejar(pipe())) == "aviso"
    assert m.enviados == [] and avisos[0][1] == "repo7 !1: feat"


def test_al_stop_409_rediferido_los_siguientes(mundo):
    auto, m, _a, _p, _r = mundo
    m.status = "working"
    run(auto.manejar(pipe()))
    run(auto.manejar(hilo()))
    run(auto.manejar(conflicto()))
    assert len(auto.pendientes_de(SID)) == 3
    m.status = "idle"
    original = m._check

    def una_vez():
        original()
        m.status = "working"
    m._check = una_vez
    run(auto.al_stop(SID))
    assert [e[0] for e in m.enviados] == ["job"]
    assert [e[0] for e in auto.pendientes_de(SID)] == ["hilo", "conflicto"]
    m._check = original
    m.status = "idle"
    run(auto.al_stop(SID))
    assert [e[0] for e in m.enviados] == ["job", "hilo", "conflicto"]


def test_excepcion_inesperada_al_mandar_avisa(mundo):
    auto, m, avisos, _p, _r = mundo

    async def boom(*a, **k):
        raise ValueError("raro")
    m.mandar_conflicto = boom
    assert run(auto.manejar(conflicto())) == "error"
    assert len(avisos) == 1


def test_job_vencido_no_traba_la_cola(mundo):
    auto, m, _a, _p, _r = mundo
    m.status = "working"
    run(auto.manejar(pipe()))
    run(auto.manejar(hilo()))
    m.status = "idle"

    async def vencido(*a, **k):
        raise GitlabError(409, "Ese job no falló en el último pipeline")
    m.mandar_job = vencido
    run(auto.al_stop(SID))
    assert [e[0] for e in m.enviados] == ["hilo"]
    assert auto.pendientes_de(SID) == []


def test_manejar_409_permanente_no_se_difiere(mundo):
    auto, m, _a, _p, _r = mundo

    async def vencido(*a, **k):
        raise GitlabError(409, "Ese job no falló en el último pipeline")
    m.mandar_job = vencido
    assert run(auto.manejar(pipe())) == "mandado"
    assert auto.pendientes_de(SID) == []


def test_urgente_solo_lo_que_necesita_a_ando(mundo):
    auto, m, avisos, _p, _r = mundo
    run(auto.manejar(Evento("review", "8:2", "Lucía te pidió revisión", "repo8 !2: x", "revisor")))
    run(auto.manejar(Evento("aprobacion", "7:1", "Lucía aprobó tu MR", "repo7 !1: x", "autor")))
    run(auto.manejar(pipe()))
    assert urgencias == [True, False, False]


def test_pedido_de_sesion_por_un_bot_es_urgente(mundo):
    auto, m, avisos, pedidos, _r = mundo
    m.abierta = False
    urgencias.clear()
    assert run(auto.manejar(hilo(bot=True))) == "sin_sesion"
    assert pedidos and urgencias == [True]
