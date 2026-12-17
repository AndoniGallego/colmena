import asyncio
import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from orquestador import despertadores as dsp
from orquestador.despertadores import Despertadores, DespertadorError
from orquestador.dominio import TraspasoError

MAD = ZoneInfo("Europe/Madrid")
ANDO = {"tipo": "ando"}


def mad(y, mo, d, h=0, mi=0):
    return datetime(y, mo, d, h, mi, tzinfo=MAD)


class Reloj:
    def __init__(self, t):
        self.t = t

    def __call__(self):
        return self.t

    def pasar(self, **kw):
        self.t = self.t + timedelta(**kw)


class Mundo:
    """Sesiones con su estado, mensajes mandados y avisos a Ando."""

    def __init__(self):
        self.estados = {"w1:p1": "idle", "w1:p2": "working"}
        self.mandados = []
        self.avisos = []
        self.falla = None

    def estado_de(self, pane):
        return self.estados.get(pane)

    async def mandar(self, pane, texto, ident):
        if self.falla:
            raise self.falla
        self.mandados.append((pane, texto, ident))

    async def avisar(self, titulo, cuerpo, pane):
        self.avisos.append((titulo, cuerpo, pane))


def nuevo(tmp_path, mundo, reloj):
    return Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar,
                         ahora=reloj)


def destino(pane="w1:p1", nombre="Sesión A"):
    return {"pane_id": pane, "nombre": nombre}


@pytest.fixture
def reloj():
    return Reloj(mad(2026, 11, 28, 15, 0))


@pytest.fixture
def mundo():
    return Mundo()


# ---------- vencimiento ----------

def test_en_minutos_vence_a_los_30(tmp_path, mundo, reloj):
    d = nuevo(tmp_path, mundo, reloj).crear(destino=destino(), texto="Retomá", disparo={"tipo": "en", "minutos": 30},
                                            origen=ANDO)
    assert d["estado"] == "pendiente"
    assert d["vence"] == int(mad(2026, 11, 28, 15, 30).timestamp())


def test_hora_que_ya_paso_hoy_es_manana(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "hora", "hora": "09:00"}, origen=ANDO)
    assert d["vence"] == int(mad(2026, 11, 29, 9, 0).timestamp())
    d2 = srv.crear(destino=destino(), texto="x", disparo={"tipo": "hora", "hora": "15:30"}, origen=ANDO)
    assert d2["vence"] == int(mad(2026, 11, 28, 15, 30).timestamp())


@pytest.mark.parametrize("disparo", [
    {"tipo": "en", "minutos": 0}, {"tipo": "en", "minutos": 721}, {"tipo": "en", "minutos": True},
    {"tipo": "hora", "hora": "25:00"}, {"tipo": "hora"}, {"tipo": "otro"},
    {"tipo": "sesion_termina", "sesion": ""}, {"tipo": "pipeline_termina", "mr": "abc"},
])
def test_disparo_invalido(tmp_path, mundo, reloj, disparo):
    with pytest.raises(DespertadorError) as exc:
        nuevo(tmp_path, mundo, reloj).crear(destino=destino(), texto="x", disparo=disparo, origen=ANDO)
    assert exc.value.codigo == "argumentos_invalidos"


def test_texto_con_control_o_largo_se_rechaza(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    for texto in ("", "a" * (dsp.MAX_TEXTO + 1), "hola\x07"):
        with pytest.raises(DespertadorError):
            srv.crear(destino=destino(), texto=texto, disparo={"tipo": "en", "minutos": 5}, origen=ANDO)


# ---------- topes e idempotencia ----------

def test_tope_por_sesion_y_total(tmp_path, mundo, reloj, monkeypatch):
    srv = nuevo(tmp_path, mundo, reloj)
    for _ in range(dsp.MAX_POR_SESION):
        srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)
    with pytest.raises(DespertadorError) as exc:
        srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)
    assert exc.value.codigo == "tope"
    monkeypatch.setattr(dsp, "MAX_TOTAL", dsp.MAX_POR_SESION + 1)
    srv.crear(destino=destino("w1:p2"), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)
    with pytest.raises(DespertadorError):
        srv.crear(destino=destino("w1:p3"), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)


def test_idempotencia_por_ident(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    a = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO, ident="ped-1")
    b = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO, ident="ped-1")
    assert a["id"] == b["id"]
    assert len(srv.listar()) == 1


# ---------- persistencia ----------

def test_sobrevive_al_reinicio(tmp_path, mundo, reloj):
    a = nuevo(tmp_path, mundo, reloj).crear(destino=destino(), texto="Retomá", disparo={"tipo": "en", "minutos": 30},
                                            origen=ANDO)
    otro = nuevo(tmp_path, mundo, reloj)
    [d] = otro.listar()
    assert d["id"] == a["id"] and d["estado"] == "pendiente" and d["vence"] == a["vence"]
    assert oct((tmp_path / dsp.ESTADO_FILE).stat().st_mode & 0o777) == "0o600"


def test_archivo_ilegible_arranca_vacio_y_guarda_copia(tmp_path, mundo, reloj):
    (tmp_path / dsp.ESTADO_FILE).write_text("{roto", encoding="utf-8")
    srv = nuevo(tmp_path, mundo, reloj)
    assert srv.listar() == []
    assert list(tmp_path.glob(f"{dsp.ESTADO_FILE}.roto-*"))


# ---------- entrega ----------

def correr(coro):
    return asyncio.run(coro)


def test_entrega_a_sesion_que_espera(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="Retomá", disparo={"tipo": "en", "minutos": 30}, origen=ANDO)
    reloj.pasar(minutes=31)
    correr(srv.tick())
    assert mundo.mandados and mundo.mandados[0][0] == "w1:p1"
    assert mundo.mandados[0][1] == "Retomá"
    assert srv.get(d["id"])["estado"] == "entregado"


def test_texto_de_una_sesion_lleva_prefijo(tmp_path, mundo, reloj):
    from orquestador.dominio import PREFIJO_PEDIDO

    srv = nuevo(tmp_path, mundo, reloj)
    srv.crear(destino=destino(), texto="Mirá el deploy", disparo={"tipo": "en", "minutos": 1},
              origen={"tipo": "sesion", "pane_id": "w1:p9", "nombre": "Otra"})
    reloj.pasar(minutes=2)
    correr(srv.tick())
    assert mundo.mandados[0][1] == PREFIJO_PEDIDO + "Mirá el deploy"


def test_trabajando_queda_por_entregar_y_sale_con_el_stop(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino("w1:p2"), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    correr(srv.tick())
    assert mundo.mandados == []
    assert srv.get(d["id"])["estado"] == "por_entregar"
    mundo.estados["w1:p2"] = "done"
    correr(srv.al_stop("w1:p2"))
    assert mundo.mandados[0][0] == "w1:p2"
    assert srv.get(d["id"])["estado"] == "entregado"


def test_bloqueada_avisa_a_ando_una_vez(tmp_path, mundo, reloj):
    mundo.estados["w1:p1"] = "blocked"
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    correr(srv.tick())
    correr(srv.tick())
    assert mundo.mandados == []
    assert srv.get(d["id"])["estado"] == "por_entregar"
    assert len(mundo.avisos) == 1 and "aprobación" in mundo.avisos[0][1]


def test_sin_sesion_queda_sin_destino_y_avisa(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino("w9:p9"), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "sin_destino"
    assert mundo.avisos


def test_mandar_que_falla_por_bloqueo_queda_por_entregar(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    mundo.falla = TraspasoError(409, "la sesión espera una aprobación tuya en la terminal")
    reloj.pasar(minutes=2)
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "por_entregar"
    mundo.falla = TraspasoError(404, "Esa sesión ya no está abierta")
    correr(srv.al_stop("w1:p1"))
    assert srv.get(d["id"])["estado"] == "sin_destino"


# ---------- suspensión ----------

def test_suspension_corta_entrega_larga_saltea(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    corto = srv.crear(destino=destino(), texto="corto", disparo={"tipo": "en", "minutos": 10}, origen=ANDO)
    largo = srv.crear(destino=destino(), texto="largo", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=15)  # el largo venció hace 14 min, el corto hace 5
    correr(srv.tick())
    assert srv.get(corto["id"])["estado"] == "entregado"
    assert srv.get(largo["id"])["estado"] == "salteado"
    assert any("salteó" in a[0] or "salteó" in a[1] for a in mundo.avisos)


def test_espera_con_siesta_maxima(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    assert srv._espera() == dsp.SIESTA_MAX
    srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)
    assert srv._espera() == pytest.approx(300)
    srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    assert srv._espera() == pytest.approx(60)


# ---------- eventos ----------

def test_sesion_termina_dispara_con_el_stop_de_esa_sesion(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="La otra terminó", disparo={"tipo": "sesion_termina", "sesion": "w1:p2"},
                  origen=ANDO)
    correr(srv.al_stop("w1:p1"))  # el Stop de otra sesión no cuenta
    assert srv.get(d["id"])["estado"] == "pendiente"
    correr(srv.al_stop("w1:p2"))
    assert srv.get(d["id"])["estado"] == "entregado"
    assert mundo.mandados[0][0] == "w1:p1"


def test_pipeline_termina_suma_el_resultado(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="Revisalo", disparo={"tipo": "pipeline_termina", "mr": "7:12"},
                  origen=ANDO)
    correr(srv.pipeline_termino("7:13", "ok"))
    assert srv.get(d["id"])["estado"] == "pendiente"
    correr(srv.pipeline_termino("7:12", "fallo"))
    assert srv.get(d["id"])["estado"] == "entregado"
    assert "El pipeline del MR !12 terminó: falló" in mundo.mandados[0][1]
    assert mundo.mandados[0][1].endswith("Revisalo")


def test_evento_vence_a_las_24_horas(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "sesion_termina", "sesion": "w1:p2"}, origen=ANDO)
    reloj.pasar(hours=25)
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "vencido"


# ---------- cancelar y listar ----------

def test_cancelar_solo_los_propios(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    sesion = {"tipo": "sesion", "pane_id": "w1:p1", "nombre": "A"}
    d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=sesion)
    with pytest.raises(DespertadorError) as exc:
        srv.cancelar(d["id"], origen_pane="w1:p2")
    assert exc.value.codigo == "no_encontrada"
    assert srv.cancelar(d["id"], origen_pane="w1:p1")["estado"] == "cancelado"
    # Ando cancela cualquiera
    e = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=sesion)
    assert srv.cancelar(e["id"])["estado"] == "cancelado"


def test_listar_por_sesion_y_descripcion(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 30}, origen=ANDO)
    srv.crear(destino=destino("w1:p2"), texto="y", disparo={"tipo": "pipeline_termina", "mr": "7:12"}, origen=ANDO)
    [a] = srv.listar(pane="w1:p1")
    assert a["cuando_texto"] == "15:30"
    [b] = srv.listar(pane="w1:p2")
    assert b["cuando_texto"] == "al terminar !12"


def test_historial_acotado(tmp_path, mundo, reloj, monkeypatch):
    monkeypatch.setattr(dsp, "MAX_TERMINADOS", 3)
    srv = nuevo(tmp_path, mundo, reloj)
    for _ in range(5):
        d = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 5}, origen=ANDO)
        srv.cancelar(d["id"])
    data = json.loads((tmp_path / dsp.ESTADO_FILE).read_text())
    assert len(data["items"]) == 3


# ---------- Stop del hilo principal ----------

def test_solo_el_stop_del_hilo_principal_cuenta():
    from orquestador.estado_sesiones import EstadoSesiones
    from orquestador.ganchos.mensaje import Ids, MensajeGancho

    ids = Ids(None, "w1:p1", "w1:t1", "w1", "s1")
    estados = EstadoSesiones(clock=lambda: 100.0)
    filtro = dsp.FiltroStop(estados)
    vistos = []

    def recibir(evento, t, **datos):
        estados._clock = lambda: t
        estados.recibir(MensajeGancho(evento, "global", ids, datos), "w1:p1")

    estados.observadores.append(lambda pane, evento: filtro.es_fin_de_turno(pane, evento) and vistos.append(pane))
    recibir("UserPromptSubmit", 101.0)
    recibir("Stop", 102.0, last_assistant_message="listo")
    assert vistos == ["w1:p1"]
    # Un subagente que termina después no es otro fin de turno.
    recibir("SubagentStop", 103.0, agent_id="ag1")
    recibir("Stop", 104.0, agent_id="ag1", last_assistant_message="sub")
    assert vistos == ["w1:p1"]


def test_el_que_se_programa_una_sesion_a_si_misma_no_lleva_prefijo_ajeno(tmp_path, mundo, reloj):
    from orquestador.dominio import PREFIJO_PEDIDO

    d = nuevo(tmp_path, mundo, reloj)
    d.crear(destino=destino(), texto="retomá", disparo={"tipo": "en", "minutos": 1},
            origen={"tipo": "sesion", "pane_id": "w1:p1", "nombre": "Sesión A"})
    reloj.pasar(minutes=2)
    asyncio.run(d.tick())
    [(_, texto, _)] = mundo.mandados
    assert not texto.startswith(PREFIJO_PEDIDO) and texto == dsp.PREFIJO_PROPIO + "retomá"


def test_describir_disparo():
    assert dsp.describir_disparo({"tipo": "hora", "hora": "09:30"}) == "a las 09:30"
    assert dsp.describir_disparo({"tipo": "en", "minutos": 90}) == "en 90 min"
    assert dsp.describir_disparo({"tipo": "sesion_termina", "sesion": "w1:p1", "nombre": "A"}) == "cuando termine A"
    assert dsp.describir_disparo({"tipo": "pipeline_termina", "mr": "1:22"}) == \
        "cuando termine el pipeline del MR !22"


# ---------- fallas de entrega: tope, backoff y el bucle que siempre cede ----------

class Desbocado(BaseException):
    """Corta un bucle que no para de reintentar: atraviesa los `except Exception`."""


def _crear_vencido(srv, reloj, pane="w1:p1"):
    d = srv.crear(destino=destino(pane), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    return d


@pytest.mark.parametrize("falla,estado", [
    (TraspasoError(400, "no se le puede mandar un mensaje al orquestador"), "fallido"),
    (TraspasoError(502, "Las terminales no responden"), "por_entregar"),
    (TraspasoError(409, "la sesión espera una aprobación tuya en la terminal"), "por_entregar"),
])
def test_bucle_no_reintenta_al_instante_y_cede(tmp_path, mundo, reloj, falla, estado):
    llamadas = []

    async def mandar(pane, texto, ident):  # falla sin ceder nunca el control, como MensajeService con un 400
        llamadas.append(ident)
        if len(llamadas) > 20:
            raise Desbocado()
        raise falla

    srv = Despertadores(tmp_path, mandar=mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj)
    d = _crear_vencido(srv, reloj)

    async def escenario():
        tarea = asyncio.create_task(srv.bucle())
        await asyncio.sleep(0.05)
        vivo = not tarea.done()
        tarea.cancel()
        try:
            await tarea
        except (asyncio.CancelledError, Desbocado):
            pass
        return vivo

    assert correr(escenario()) is True
    assert len(llamadas) == 1
    assert srv.get(d["id"])["estado"] == estado


def test_falla_definitiva_va_a_fallido_y_avisa_una_vez(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = _crear_vencido(srv, reloj)
    mundo.falla = TraspasoError(400, "esa sesión está en el workspace protegido")
    correr(srv.tick())
    reloj.pasar(hours=1)
    correr(srv.tick())
    correr(srv.al_stop("w1:p1"))
    assert srv.get(d["id"])["estado"] == "fallido"
    assert len(mundo.avisos) == 1 and "falló" in mundo.avisos[0][0].lower()


def test_falla_transitoria_reintenta_con_espera_y_falla_al_tercer_intento(tmp_path, mundo, reloj):
    idents = []

    async def mandar(pane, texto, ident):
        idents.append(ident)
        raise TraspasoError(502, "Las terminales no responden")

    srv = Despertadores(tmp_path, mandar=mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj)
    d = _crear_vencido(srv, reloj)
    correr(srv.tick())
    assert len(idents) == 1 and srv.get(d["id"])["estado"] == "por_entregar"
    correr(srv.tick())  # todavía no pasaron los 30 s
    assert len(idents) == 1
    assert srv._espera() <= 30
    reloj.pasar(seconds=31)
    correr(srv.tick())
    assert len(idents) == 2
    reloj.pasar(seconds=60)
    correr(srv.tick())  # el segundo reintento espera 2 min
    assert len(idents) == 2
    reloj.pasar(seconds=61)
    correr(srv.tick())
    assert len(idents) == 3
    assert srv.get(d["id"])["estado"] == "fallido"
    assert len(mundo.avisos) == 1
    reloj.pasar(hours=1)
    correr(srv.tick())
    assert len(idents) == 3
    assert len(set(idents)) == 1, "el ident tiene que ser estable entre intentos"


def test_reintento_vencido_con_la_sesion_trabajando_no_despierta_cada_segundo(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = _crear_vencido(srv, reloj)
    mundo.falla = TraspasoError(502, "Las terminales no responden")
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "por_entregar"
    mundo.estados["w1:p1"] = "working"
    reloj.pasar(seconds=60)  # el reintento ya venció, pero la sesión trabaja: sale con su Stop
    correr(srv.tick())
    assert srv._espera() == dsp.SIESTA_MAX


def test_incierto_no_se_reintenta_y_avisa(tmp_path, mundo, reloj):
    from orquestador.mensaje import UNCERTAIN

    srv = nuevo(tmp_path, mundo, reloj)
    d = _crear_vencido(srv, reloj)
    mundo.falla = TraspasoError(409, UNCERTAIN)
    correr(srv.tick())
    mundo.falla = None
    reloj.pasar(hours=1)
    correr(srv.tick())
    correr(srv.al_stop("w1:p1"))
    assert mundo.mandados == []
    assert srv.get(d["id"])["estado"] == "incierto"
    assert len(mundo.avisos) == 1


def test_ya_se_mando_cuenta_como_entregado(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = _crear_vencido(srv, reloj)
    mundo.falla = TraspasoError(409, "Ya se mandó ese mensaje")
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "entregado"
    assert mundo.avisos == []


def test_por_entregar_vence_a_las_24_horas(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    d = _crear_vencido(srv, reloj, "w1:p2")  # trabajando
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "por_entregar"
    reloj.pasar(hours=25)
    correr(srv.tick())
    assert srv.get(d["id"])["estado"] == "vencido"
    assert mundo.avisos


# ---------- reinicio con el tablero todavía vacío ----------

def test_reinicio_con_tablero_vacio_no_marca_sin_destino(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    esperando = srv.crear(destino=destino("w1:p2"), texto="espera", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    correr(srv.tick())
    assert srv.get(esperando["id"])["estado"] == "por_entregar"
    vencido = srv.crear(destino=destino(), texto="otro", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)

    tablero = {"listo": False}

    def estado_de(pane):
        return mundo.estado_de(pane) if tablero["listo"] else dsp.SIN_TABLERO

    reiniciado = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=estado_de, avisar=mundo.avisar, ahora=reloj)
    correr(reiniciado.tick())
    correr(reiniciado.al_stop("w1:p2"))
    assert reiniciado.get(esperando["id"])["estado"] == "por_entregar"
    assert reiniciado.get(vencido["id"])["estado"] == "pendiente"
    assert mundo.avisos == [] and mundo.mandados == []
    assert reiniciado._espera() <= 5

    tablero["listo"] = True
    mundo.estados["w1:p2"] = "idle"
    correr(reiniciado.tick())
    assert reiniciado.get(esperando["id"])["estado"] == "entregado"
    assert reiniciado.get(vencido["id"])["estado"] == "entregado"
    assert mundo.avisos == []


# ---------- destinos que nunca van a aceptar el mensaje ----------

def test_no_se_programa_para_el_orquestador_ni_la_protegida(tmp_path, mundo, reloj):
    prohibidos = {"w0:p0": "No se le puede programar un despertador al orquestador."}
    srv = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj,
                        destino_prohibido=prohibidos.get)
    with pytest.raises(DespertadorError) as exc:
        srv.crear(destino=destino("w0:p0"), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    assert exc.value.codigo == "destino_protegido"
    assert srv.listar() == []
    assert srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)


# ---------- archivo con ítems rotos ----------

def test_cargar_descarta_items_sin_estado_o_sin_pane(tmp_path, mundo, reloj):
    srv = nuevo(tmp_path, mundo, reloj)
    bueno = srv.crear(destino=destino(), texto="x", disparo={"tipo": "en", "minutos": 30}, origen=ANDO)
    data = json.loads((tmp_path / dsp.ESTADO_FILE).read_text())
    base = data["items"][0]
    data["items"] += [
        {**base, "id": "a" * 32, "estado": "raro"},
        {k: v for k, v in base.items() if k != "estado"} | {"id": "b" * 32},
        {**base, "id": "c" * 32, "destino": {"nombre": "sin pane"}},
        {**base, "id": "d" * 32, "destino": {"pane_id": "../../x y"}},
    ]
    (tmp_path / dsp.ESTADO_FILE).write_text(json.dumps(data))
    otra = nuevo(tmp_path, mundo, reloj)
    assert [d["id"] for d in otra.listar()] == [bueno["id"]]
    correr(otra.tick())


def test_cancela_si_hubo_actividad_desde_la_hora_marcada(tmp_path, reloj, mundo):
    visto = []

    def actividad(pane, desde):
        visto.append((pane, desde))
        return True

    d = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj,
                      actividad_desde=actividad)
    item = d.crear(destino=destino(), texto="seguí", disparo={"tipo": "en", "minutos": 1}, origen=ANDO,
                   cancelar_si_actividad_desde=1234)
    reloj.pasar(minutes=2)
    asyncio.run(d.tick())
    assert mundo.mandados == []
    assert d.get(item["id"])["estado"] == "cancelado"
    assert d.get(item["id"])["motivo"] == "actividad"
    assert visto == [("w1:p1", 1234)]


def test_sin_actividad_o_sin_marca_se_entrega_igual(tmp_path, reloj, mundo):
    d = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj,
                      actividad_desde=lambda pane, desde: False)
    d.crear(destino=destino(), texto="a", disparo={"tipo": "en", "minutos": 1}, origen=ANDO,
            cancelar_si_actividad_desde=1234)
    d2 = Despertadores(tmp_path / "otro", mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar,
                       ahora=reloj, actividad_desde=lambda pane, desde: True)
    d2.crear(destino=destino(), texto="b", disparo={"tipo": "en", "minutos": 1}, origen=ANDO)
    reloj.pasar(minutes=2)
    asyncio.run(d.tick())
    asyncio.run(d2.tick())
    assert [m[1].endswith(x) for m, x in zip(mundo.mandados, ("a", "b"))] == [True, True]


def test_actividad_humana_cablea_estado_y_escrituras_de_colmena(tmp_path, reloj, mundo):
    from orquestador.composicion import actividad_humana_desde, vincular_prompts_de_colmena
    from orquestador.estado_sesiones import EstadoSesiones
    from orquestador.ganchos.mensaje import Ids, MensajeGancho
    from orquestador.telemetria_respuesta import SeguidorRespuestas

    t = [1000.0]
    estados = EstadoSesiones(clock=lambda: 0.0, wall_clock=lambda: t[0])
    seguidor = SeguidorRespuestas(lambda *a, **k: None, wall=lambda: t[0])
    vincular_prompts_de_colmena(estados, seguidor)

    def prompt(pane, **datos):
        ids = Ids(None, pane, "w1:t1", "w1", "s-" + pane)
        estados.recibir(MensajeGancho("UserPromptSubmit", "global", ids, datos), pane)

    mundo.estados.update({"w1:p4": "idle", "w1:p5": "idle"})
    d = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj,
                      actividad_desde=actividad_humana_desde(estados))
    for pane in ("w1:p1", "w1:p4", "w1:p5"):
        d.crear(destino=destino(pane), texto="seguí", disparo={"tipo": "en", "minutos": 1}, origen=ANDO,
                cancelar_si_actividad_desde=999)
    t[0] = 1010.0
    prompt("w1:p1", es_aviso_colmena=True)  # aviso marcado de Colmena
    seguidor.escribio_colmena("w1:p4")  # despertador o programada: el texto no lleva marca
    t[0] = 1011.0
    prompt("w1:p4", es_aviso_colmena=False)
    t[0] = 1100.0
    prompt("w1:p5", es_aviso_colmena=False)  # Ando escribió
    reloj.pasar(minutes=2)
    asyncio.run(d.tick())
    assert sorted(m[0] for m in mundo.mandados) == ["w1:p1", "w1:p4"]
    assert [x["motivo"] for x in d.listar() if x["estado"] == "cancelado"] == ["actividad"]


def _atribucion():
    from orquestador.composicion import actividad_humana_desde, vincular_prompts_de_colmena
    from orquestador.estado_sesiones import EstadoSesiones
    from orquestador.ganchos.mensaje import Ids, MensajeGancho
    from orquestador.telemetria_respuesta import SeguidorRespuestas

    t = [1000.0]
    estados = EstadoSesiones(clock=lambda: t[0], wall_clock=lambda: t[0])
    seguidor = SeguidorRespuestas(lambda *a, **k: None, wall=lambda: t[0])
    vincular_prompts_de_colmena(estados, seguidor)

    def prompt(pane="w1:p1", **datos):
        ids = Ids(None, pane, "w1:t1", "w1", "s-" + pane)
        estados.recibir(MensajeGancho("UserPromptSubmit", "global", ids, datos), pane)

    return t, seguidor, prompt, actividad_humana_desde(estados)


def test_prompt_intercalado_entre_dos_escrituras_de_colmena_no_es_humano():
    t, seguidor, prompt, actividad = _atribucion()
    t[0] = 1000.0
    seguidor.escribio_colmena("w1:p1")
    t[0] = 1008.0
    seguidor.escribio_colmena("w1:p1")
    t[0] = 1005.0
    prompt()
    t[0] = 1009.0
    prompt()
    assert actividad("w1:p1", 0) is False


def test_prompt_de_colmena_en_cola_mucho_rato_no_es_humano():
    t, seguidor, prompt, actividad = _atribucion()
    seguidor.escribio_colmena("w1:p1")
    t[0] = 1030.0
    prompt()
    assert actividad("w1:p1", 0) is False


def test_prompt_humano_sin_escrituras_pendientes_es_humano():
    t, seguidor, prompt, actividad = _atribucion()
    seguidor.escribio_colmena("w1:p1")
    t[0] = 1001.0
    prompt()
    t[0] = 1002.0
    prompt()
    assert actividad("w1:p1", 0) is True


def test_escritura_de_colmena_vencida_no_se_atribuye_a_un_prompt_posterior():
    t, seguidor, prompt, actividad = _atribucion()
    seguidor.escribio_colmena("w1:p1")
    t[0] = 1121.0
    prompt()
    assert actividad("w1:p1", 0) is True


def test_las_escrituras_pendientes_son_por_pane():
    t, seguidor, prompt, actividad = _atribucion()
    seguidor.escribio_colmena("w1:p2")
    t[0] = 1001.0
    prompt("w1:p1")
    assert actividad("w1:p1", 0) is True


def test_aviso_marcado_sigue_siendo_de_colmena():
    t, seguidor, prompt, actividad = _atribucion()
    prompt(es_aviso_colmena=True)
    assert actividad("w1:p1", 0) is False


def test_cancelar_si_actividad_invalido_en_disco_se_descarta(tmp_path, reloj, mundo):
    d = nuevo(tmp_path, mundo, reloj)
    for valor in ("x", True, None, [1]):
        d.crear(destino=destino(), texto="a", disparo={"tipo": "en", "minutos": 1}, origen=ANDO,
                cancelar_si_actividad_desde=1)
        d._items[-1]["cancelar_si_actividad_desde"] = valor
        d._guardar()
    llamadas = []
    otra = Despertadores(tmp_path, mandar=mundo.mandar, estado_de=mundo.estado_de, avisar=mundo.avisar, ahora=reloj,
                         actividad_desde=lambda p, desde: llamadas.append(desde) or False)
    assert all("cancelar_si_actividad_desde" not in it for it in otra._items) and len(otra._items) == 4
    reloj.pasar(minutes=2)
    asyncio.run(otra.tick())
    assert llamadas == [] and len(mundo.mandados) == 4
