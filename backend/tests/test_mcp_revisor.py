"""colmena_revisor: el Revisor de fondo se pide sin aprobación y llega con el origen de la sesión."""
import asyncio
from types import SimpleNamespace

import pytest
from test_mcp_tasks import YO, _Push

from orquestador import mcp_canal, mcp_ops
from orquestador.dominio import TraspasoError
from orquestador.pedidos_pestana import PedidosPestanaStore
from orquestador.pedidos_sesion import PedidosSesion

ARGS = {"carpeta": "/r", "pedido": "x", "base": "main", "tests": "ok"}


class IasFalsa:
    def __init__(self, ia="codex", modelo="gpt-5"):
        self.par = (ia, modelo)

    def de(self, trabajo):
        assert trabajo == "revisor"
        return self.par


class RunnerRevisor:
    def __init__(self, error=None):
        self.error = error
        self.llamadas = []

    async def lanzar_revisor(self, **kw):
        self.llamadas.append(kw)
        if self.error:
            raise self.error
        return {"id": "t1", "ia": kw["ia"], "ronda": 1}


def _armar(runner=None, ias=None):
    store = PedidosPestanaStore()
    ps = PedidosSesion(store, lambda: {}, SimpleNamespace(plan_cwds=["/r"]), _Push(), lambda c: c.close(),
                       cierres=None)

    async def listar():
        return []

    kw = {} if runner is False else {"runner": lambda: runner}
    return mcp_ops.OpsAcciones(ps, store, listar, ias=ias or IasFalsa(), **kw), store


def _error(coro) -> mcp_canal.ErrorCanal:
    with pytest.raises(mcp_canal.ErrorCanal) as exc:
        asyncio.run(coro)
    return exc.value


def test_revisor_lanza_sin_pedido_y_con_origen_de_la_sesion():
    runner = RunnerRevisor()
    ops, store = _armar(runner)
    r = asyncio.run(ops.revisor(YO, ARGS))
    assert r == {"revisor_id": "t1", "ia": "codex", "estado": "corriendo", "ronda": 1} and store.listar_pendientes() == []
    kw = runner.llamadas[0]
    assert kw["origen"]["pane_id"] == YO["pane_id"] and kw["origen"]["session_id"] == YO["claude_session_id"]
    assert kw["origen"]["tipo"] == "claude"
    assert (kw["carpeta"], kw["pedido"], kw["base"], kw["tests"], kw["ia"], kw["modelo"]) == (
        "/r", "x", "main", "ok", "codex", "gpt-5")


def test_ia_pedida_distinta_de_ajustes_no_hereda_el_modelo():
    runner = RunnerRevisor()
    ops, _ = _armar(runner)
    asyncio.run(ops.revisor(YO, {**ARGS, "ia": "gemini"}))
    assert (runner.llamadas[0]["ia"], runner.llamadas[0]["modelo"]) == ("gemini", "")
    asyncio.run(ops.revisor(YO, {**ARGS, "ia": "codex"}))
    assert (runner.llamadas[1]["ia"], runner.llamadas[1]["modelo"]) == ("codex", "gpt-5")


@pytest.mark.parametrize("ias,extra", [(IasFalsa("claude", ""), {}), (IasFalsa("cursor", ""), {"ia": "claude"})])
def test_revisor_con_claude_pide_subagente(ias, extra):
    ops, _ = _armar(RunnerRevisor(), ias)
    assert _error(ops.revisor(YO, {**ARGS, **extra})).codigo == "usar_subagente"


def test_revisor_argumentos_invalidos():
    ops, _ = _armar(RunnerRevisor())
    assert _error(ops.revisor(YO, {**ARGS, "ia": "gpt"})).codigo == "argumentos_invalidos"
    assert _error(ops.revisor(YO, {k: v for k, v in ARGS.items() if k != "tests"})).codigo == "argumentos_invalidos"
    assert _error(ops.revisor(YO, {**ARGS, "otra": 1})).codigo == "argumentos_invalidos"


def test_revisor_sin_runner_o_sin_binario_no_esta_disponible():
    ops, _ = _armar(None)
    assert _error(ops.revisor(YO, ARGS)).codigo == "no_disponible"
    ops, _ = _armar(RunnerRevisor(TraspasoError(503, "No encuentro codex en la notebook")))
    assert _error(ops.revisor(YO, ARGS)).codigo == "no_disponible"


def test_revisor_cupo_lleno_tope_con_retry_after():
    ops, _ = _armar(RunnerRevisor(TraspasoError(429, "lleno", {"retry_after": 30})))
    e = _error(ops.revisor(YO, ARGS))
    assert e.codigo == "tope_alcanzado" and e.extra["retry_after"] == 30


def test_revisor_400_del_runner_son_argumentos_invalidos():
    ops, _ = _armar(RunnerRevisor(TraspasoError(400, "Esa base no existe en la copia")))
    e = _error(ops.revisor(YO, ARGS))
    assert e.codigo == "argumentos_invalidos" and "base" in e.mensaje


def test_revisor_en_sesion_de_modo_no_permitido():
    ops, _ = _armar(RunnerRevisor())
    assert _error(ops.revisor({**YO, "modo": "copiloto"}, ARGS)).codigo == "sesion_no_permitida"


@pytest.mark.parametrize("clave,largo", [("carpeta", 4097), ("pedido", 2001), ("tests", 2001), ("base", 201)])
def test_revisor_valida_longitudes_contra_el_esquema(clave, largo):
    runner = RunnerRevisor()
    ops, _ = _armar(runner)
    assert _error(ops.revisor(YO, {**ARGS, clave: "a" * largo})).codigo == "argumentos_invalidos"
    assert runner.llamadas == []


def test_ronda_3_es_tope_alcanzado_sin_retry_after_y_dice_que_hacer():
    ops, _ = _armar(RunnerRevisor(TraspasoError(423, "no hay ronda 3: contale a Ando lo que quede")))
    e = _error(ops.revisor(YO, ARGS))
    assert e.codigo == "tope_alcanzado" and "retry_after" not in e.extra
    d = e.como_dict()
    assert "no hay ronda 3" in d["mensaje"] and "Esperá lo que diga retry_after" not in d["mensaje"]


@pytest.mark.parametrize("error,codigo,frase", [
    (TraspasoError(400, "Base inválida"), "argumentos_invalidos", "reintentá una vez"),
    (TraspasoError(503, "sin binario"), "no_disponible", "subagente nuevo"),
    (TraspasoError(429, "lleno", {"retry_after": 5}), "tope_alcanzado", "subagente nuevo"),
])
def test_errores_del_revisor_dicen_que_hacer_en_la_respuesta(error, codigo, frase):
    ops, _ = _armar(RunnerRevisor(error))
    d = _error(ops.revisor(YO, ARGS)).como_dict()
    assert d["codigo"] == codigo and frase in d["mensaje"] and "subagente" in d["mensaje"]


def test_usar_subagente_y_sesion_no_permitida_dicen_subagente():
    ops, _ = _armar(RunnerRevisor(), IasFalsa("claude", ""))
    assert "subagente nuevo" in _error(ops.revisor(YO, ARGS)).como_dict()["mensaje"]
    ops, _ = _armar(RunnerRevisor())
    assert "subagente nuevo" in _error(ops.revisor({**YO, "modo": "copiloto"}, ARGS)).como_dict()["mensaje"]


def test_descripcion_de_la_herramienta_corta():
    from orquestador.mcp_colmena import _POR_NOMBRE
    assert len(_POR_NOMBRE["colmena_revisor"][3]) < 330 and "ronda" in _POR_NOMBRE["colmena_revisor"][3]
