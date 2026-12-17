"""Problemas que reporta una sesión con colmena_reportar_problema: store, dedupe, tope y op del canal."""
import asyncio
import json

import pytest

from orquestador import mcp_canal
from orquestador.mcp_ops import OpsProblemas
from orquestador.problemas import ProblemaError, ProblemasStore

YO = {"sesion_id": "g1:p1", "pane_id": "g1:p1", "nombre": "Yo", "claude_session_id": "c-yo", "modo": None}


class Reloj:
    def __init__(self):
        self.t = 1_000_000.0

    def __call__(self):
        return self.t


def _store(tmp_path, reloj=None):
    return ProblemasStore(tmp_path, wall=reloj or Reloj())


def test_reporta_y_persiste(tmp_path):
    st = _store(tmp_path)
    item, nuevo = st.reportar("g1:p1", "Yo", "credencial", "El token de GitLab da 401")
    assert nuevo is True
    assert (item["sesion_id"], item["nombre"], item["tipo"], item["detalle"]) == (
        "g1:p1", "Yo", "credencial", "El token de GitLab da 401")
    assert item["visto"] is False and item["repeticiones"] == 1 and item["ts"] == 1_000_000
    otro = _store(tmp_path)
    assert [i["id"] for i in otro.listar()] == [item["id"]]
    assert (tmp_path / "problemas.json").stat().st_mode & 0o777 == 0o600


def test_dedupe_dentro_de_diez_minutos(tmp_path):
    r = Reloj()
    st = _store(tmp_path, r)
    a, _ = st.reportar("g1:p1", "Yo", "entorno", "docker caído")
    r.t += 599
    b, nuevo = st.reportar("g1:p1", "Yo", "entorno", "docker caído")
    assert nuevo is False and b["id"] == a["id"] and b["repeticiones"] == 2 and len(st.listar()) == 1
    r.t += 601  # contado desde la última repetición: ya pasaron más de 10 min
    c, nuevo = st.reportar("g1:p1", "Yo", "entorno", "docker caído")
    assert nuevo is True and c["id"] != a["id"] and len(st.listar()) == 2


def test_dedupe_distingue_sesion_tipo_y_detalle(tmp_path):
    st = _store(tmp_path)
    st.reportar("g1:p1", "Yo", "entorno", "x")
    assert st.reportar("g2:p1", "Otra", "entorno", "x")[1] is True
    assert st.reportar("g1:p1", "Yo", "otro", "x")[1] is True
    assert st.reportar("g1:p1", "Yo", "entorno", "y")[1] is True


def test_dedupe_reabre_el_visto(tmp_path):
    st = _store(tmp_path)
    a, _ = st.reportar("g1:p1", "Yo", "otro", "algo")
    st.marcar_visto(a["id"])
    b, nuevo = st.reportar("g1:p1", "Yo", "otro", "algo")
    assert nuevo is False and b["visto"] is False


def test_tope_por_sesion_por_hora(tmp_path):
    r = Reloj()
    st = _store(tmp_path, r)
    for i in range(10):
        st.reportar("g1:p1", "Yo", "otro", f"problema {i}")
    with pytest.raises(ProblemaError) as exc:
        st.reportar("g1:p1", "Yo", "otro", "uno más")
    assert exc.value.codigo == "tope_alcanzado" and exc.value.reintentar_en > 0
    assert st.reportar("g2:p1", "Otra", "otro", "otra sesión")[1] is True
    r.t += 3601
    assert st.reportar("g1:p1", "Yo", "otro", "uno más")[1] is True


def test_validacion(tmp_path):
    st = _store(tmp_path)
    with pytest.raises(ProblemaError):
        st.reportar("g1:p1", "Yo", "inventado", "x")
    with pytest.raises(ProblemaError):
        st.reportar("g1:p1", "Yo", "otro", "   ")
    with pytest.raises(ProblemaError):
        st.reportar("g1:p1", "Yo", "otro", "x" * 401)


def test_el_detalle_se_limpia_de_control(tmp_path):
    st = _store(tmp_path)
    item, _ = st.reportar("g1:p1", "Yo", "otro", "linea\x00uno\x1b[31m\n  y   dos")
    assert "\x00" not in item["detalle"] and "\x1b" not in item["detalle"] and "\n" not in item["detalle"]
    assert "uno" in item["detalle"] and "dos" in item["detalle"]


def test_visto_borrar_y_pendientes(tmp_path):
    st = _store(tmp_path)
    a, _ = st.reportar("g1:p1", "Yo", "otro", "a")
    b, _ = st.reportar("g1:p1", "Yo", "otro", "b")
    assert st.marcar_visto(a["id"])["visto"] is True
    assert st.marcar_visto("0" * 32) is None
    assert st.marcar_todos_vistos() == 1
    assert all(i["visto"] for i in st.listar())
    assert st.borrar(a["id"]) is True and st.borrar(a["id"]) is False
    assert [i["id"] for i in st.listar()] == [b["id"]]
    assert st.borrar_vistos() == 1 and st.listar() == []


def test_archivo_roto_arranca_vacio(tmp_path):
    (tmp_path / "problemas.json").write_text("{no json")
    assert _store(tmp_path).listar() == []
    (tmp_path / "problemas.json").write_text(json.dumps({"items": [{"id": 1}, "x"]}))
    assert _store(tmp_path).listar() == []


def test_tope_de_items_guardados(tmp_path):
    r = Reloj()
    st = _store(tmp_path, r)
    for i in range(205):
        r.t += 400
        st.reportar(f"g{i}:p1", "S", "otro", "x")
    assert len(st.listar()) == 200


# --- op del canal ---

class Avisos:
    def __init__(self, falla=False):
        self.llamadas = []
        self.falla = falla

    async def __call__(self, nombre, tipo, detalle, tag, pane_id=""):
        self.llamadas.append((nombre, tipo, detalle, tag, pane_id))
        if self.falla:
            raise RuntimeError("push caído")


def _ops(tmp_path, avisos=None, emitidos=None):
    st = _store(tmp_path)
    avisos = avisos if avisos is not None else Avisos()
    ops = OpsProblemas(st, avisos, emit=lambda: (emitidos if emitidos is not None else []).append(1))
    return ops, st, avisos


def _error(coro) -> mcp_canal.ErrorCanal:
    with pytest.raises(mcp_canal.ErrorCanal) as exc:
        asyncio.run(coro)
    return exc.value


def test_op_registra_avisa_y_responde(tmp_path):
    emitidos = []
    ops, st, avisos = _ops(tmp_path, emitidos=emitidos)
    r = asyncio.run(ops.reportar_problema(YO, {"tipo": "falta_archivo", "detalle": "No está el archivo de prueba"}))
    assert r["ok"] is True and "anotado" in r["detalle"] and "seguí si podés" in r["detalle"]
    [item] = st.listar()
    assert (item["sesion_id"], item["nombre"], item["tipo"]) == ("g1:p1", "Yo", "falta_archivo")
    assert avisos.llamadas == [("Yo", "falta_archivo", "No está el archivo de prueba", f"problema-{item['id']}", "g1:p1")]
    assert emitidos == [1]


def test_op_repetido_no_manda_otro_push(tmp_path):
    ops, st, avisos = _ops(tmp_path)
    args = {"tipo": "entorno", "detalle": "docker caído"}
    asyncio.run(ops.reportar_problema(YO, args))
    r = asyncio.run(ops.reportar_problema(YO, args))
    assert r["ok"] is True and len(avisos.llamadas) == 1 and st.listar()[0]["repeticiones"] == 2


def test_op_sigue_si_el_push_falla(tmp_path):
    ops, st, _ = _ops(tmp_path, Avisos(falla=True))
    r = asyncio.run(ops.reportar_problema(YO, {"tipo": "otro", "detalle": "algo"}))
    assert r["ok"] is True and len(st.listar()) == 1


@pytest.mark.parametrize("args", [{"tipo": "otro"}, {"detalle": "x"}, {"tipo": "raro", "detalle": "x"},
                                  {"tipo": "otro", "detalle": "x" * 401}, {"tipo": "otro", "detalle": ""},
                                  {"tipo": "otro", "detalle": "x", "sesion": "g2:p1"}])
def test_op_argumentos_invalidos(tmp_path, args):
    ops, st, avisos = _ops(tmp_path)
    assert _error(ops.reportar_problema(YO, args)).codigo == "argumentos_invalidos"
    assert st.listar() == [] and avisos.llamadas == []


def test_op_tope_devuelve_error_claro(tmp_path):
    ops, _, _ = _ops(tmp_path)
    for i in range(10):
        asyncio.run(ops.reportar_problema(YO, {"tipo": "otro", "detalle": f"p{i}"}))
    e = _error(ops.reportar_problema(YO, {"tipo": "otro", "detalle": "p11"}))
    assert e.codigo == "tope_alcanzado" and "retry_after" in e.extra


def test_handlers_y_herramienta(tmp_path):
    from orquestador.mcp_colmena import _POR_NOMBRE, ServidorStdio

    ops, _, _ = _ops(tmp_path)
    assert set(ops.handlers()) == {"reportar_problema"}
    assert "reportar_problema" in mcp_canal.OPS and "reportar_problema" not in mcp_canal.OPS_ACCION
    d = ServidorStdio._definicion(_POR_NOMBRE["colmena_reportar_problema"])
    assert d["annotations"]["readOnlyHint"] is False and "execution" not in d
    esq = d["inputSchema"]
    assert esq["required"] == ["tipo", "detalle"]
    assert esq["properties"]["tipo"]["enum"] == ["falta_archivo", "credencial", "herramienta", "entorno", "otro"]
    assert esq["properties"]["detalle"]["maxLength"] == 400


def test_el_detalle_se_redacta_antes_de_guardar_y_de_avisar(tmp_path):
    ops, st, avisos = _ops(tmp_path)
    asyncio.run(ops.reportar_problema(YO, {"tipo": "credencial", "detalle": "falla con token=abc123secretXYZ y Bearer zzzsecretzzz"}))
    [item] = st.listar()
    assert "abc123secretXYZ" not in item["detalle"] and "zzzsecretzzz" not in item["detalle"]
    assert "abc123secretXYZ" not in json.dumps(avisos.llamadas) and "zzzsecretzzz" not in json.dumps(avisos.llamadas)
    assert "abc123secretXYZ" not in (tmp_path / "problemas.json").read_text()


def test_la_redaccion_no_pasa_del_maximo(tmp_path):
    st = _store(tmp_path)
    item, _ = st.reportar("g1:p1", "Yo", "otro", ("token=abcdefgh " * 25).strip())
    assert len(item["detalle"]) <= 400 and "abcdefgh" not in item["detalle"]
