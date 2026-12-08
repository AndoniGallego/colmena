"""Le avisa a la sesión que pidió una pestaña que su pedido se descartó.

El texto es fijo por motivo (no repite nada del pedido) y se entrega cuando la
sesión queda quieta (idle o done) y no le está preguntando nada a Ando; si no lo queda en VENCE_S, el aviso se tira.
Un envío que falla no se reintenta.
"""
import logging
import time
import uuid
from typing import Awaitable, Callable, Optional

from .estado_sesiones import agentes_del_tablero
from .mensaje import MensajeBody

log = logging.getLogger(__name__)

ORIGEN = "pedido-pestana-aviso"
VENCE_S = 600.0
QUIETA = ("idle", "done")
TEXTOS = {
    "fila_llena": "Colmena: tu pedido de pestaña no se abrió porque ya tenías 3 pendientes. "
                  "Esperá a que Ando los responda.",
    "cooldown": "Colmena: tu pedido de pestaña no se abrió porque llegó muy seguido del anterior. "
                "Probá de nuevo en un rato.",
    "tope": "Colmena: tu pedido de pestaña no se abrió porque hay demasiados pedidos pendientes.",
    "vencido": "Colmena: tu pedido de pestaña venció sin respuesta de Ando y no se abrió.",
    "terminal_no_encontrada": "Colmena: tu pedido para cerrar una terminal no le llegó a Ando porque no hay una "
                              "sola terminal común con ese id o nombre. Usá el id del panel (por ejemplo w2:p1); "
                              "para una sesión de Claude usá \"sesion\".",
    "sesion_sin_rama": "Colmena: tu pedido de tarea no le llegó a Ando porque tu sesión no está parada en una rama "
                       "del repo. Pedila sin base \"mi_rama\" o ponete en una rama primero.",
    "tarea_larga": "Colmena: tu pedido de tarea no le llegó a Ando porque, con lo que Colmena le agrega al texto, "
                   "no entra en el mensaje de la sesión nueva. Acortá la tarea y pedila de nuevo.",
    "cierre_no_encontrado": "Colmena: tu pedido para cerrar no le llegó a Ando porque no encontré nada con ese id o nombre.",
    "cierre_ambiguo": "Colmena: tu pedido para cerrar no le llegó a Ando porque hay más de una coincidencia con ese "
                      "nombre. Usá el id (por ejemplo w2:p1, w2:t1 o w2).",
    "cierre_protegido": "Colmena: no se puede cerrar Colmena ni un espacio protegido; el pedido no le llegó a Ando.",
    "sesion_compartida": "Colmena: esa sesión comparte la pestaña con otras terminales, así que no la cierro sola. "
                         "Si hace falta, pedí cerrar la pestaña.",
    "cierre_no_posible": "Colmena: eso no se puede cerrar desde un pedido (por ejemplo, es el único espacio abierto). "
                         "Ando lo puede cerrar desde el tablero.",
    "cierre_cambio": "Colmena: no cerré lo que pediste porque cambió desde que lo pediste.",
    "cierre_no_hecho": "Colmena: no se cerró lo que pediste (falló o no terminó de guardar a tiempo). Si hace falta, "
                       "Ando lo cierra desde el tablero.",
    "carpeta_colmena": "Colmena: es el repo de Colmena y ahí no acepta una Obrera Cursor, una tarea programada "
                       "ni una Obrera Claude con ticket (pestañas y Obreras Claude sin ticket sí, con aviso a Ando). Pedile a Ando "
                       "que lo abra desde el tablero, o hacé el trabajo con ayudantes (subagentes).",
    "ia_sin_aislamiento": "Colmena: tu pedido de Obrera no le llegó a Ando porque esa IA no tiene aislamiento en la "
                          "notebook y no sirve para Obreras. Pedila con cursor, codex o claude.",
    "carpeta_no_permitida": "Colmena: esa carpeta no está entre las que permite. No pruebes otra por tu cuenta: "
                            "decile a Ando cuál querías o que la abra a mano desde el tablero.",
}
# Códigos que solo existen en el MCP (no hay aviso de marca): qué pasó y qué hacer.
TEXTOS_MCP = {
    "tope_alcanzado": "Hiciste demasiados pedidos seguidos. Esperá lo que diga retry_after y reintentá.",
    "argumentos_invalidos": "Los argumentos no forman un pedido válido. Corregí lo que dice el mensaje y reintentá una vez.",
    "no_encontrada": "No hay una sesión, un pedido o un despertador con ese id. Verificá el id con colmena_sesiones, "
                     "colmena_pedidos o colmena_despertadores.",
    "sesion_no_permitida": "Esa sesión no se puede leer ni escribir. Probá con otra o decile a Ando.",
    "requiere_confianza": "El repo pide confianza y la da Ando desde la app, no vos. Contale a Ando.",
    "usar_subagente": "El Revisor de esta tarea es Claude: lanzá un subagente nuevo con el modelo más capaz.",
    "no_disponible": "Esa IA no está disponible en la notebook ahora. Probá con otra o avisale a Ando.",
    "colmena_no_disponible": "Colmena no responde ahora. Usá la marca [colmena-pestana] de respaldo.",
    "memoria_no_disponible": "La memoria de trabajo no está configurada o no responde. Seguí sin ella y avisale a Ando.",
}
QUE_HACER = {"tope": "Esperá a que Ando responda los pendientes y reintentá."}


def texto_mcp(motivo: str) -> str:
    """Texto del error del MCP: el mismo del aviso, sin prefijo de marca y con qué hacer."""
    if motivo in TEXTOS_MCP:
        return TEXTOS_MCP[motivo]
    base = TEXTOS.get(motivo)
    if base is None:
        return f"Colmena descartó el pedido ({motivo}). No lo repitas igual: decile a Ando qué querías hacer."
    base = base.removeprefix("Colmena: ").replace("pedido de pestaña", "pedido")
    extra = QUE_HACER.get(motivo)
    return f"{base} {extra}" if extra else base


class AvisosOrigen:
    def __init__(self, mandar: Callable[[MensajeBody], Awaitable], tablero: Callable[[], Optional[dict]],
                 spawn: Callable, reloj: Callable[[], float] = time.monotonic):
        self.mandar = mandar
        self.tablero = tablero
        self.spawn = spawn
        self.reloj = reloj
        # (sesión, motivo) -> {"origen": ..., "desde": t}
        self._pendientes: dict[tuple[str, str], dict] = {}

    @staticmethod
    def _agente(board: Optional[dict], origen: dict) -> Optional[dict]:
        agentes = list(agentes_del_tablero(board or {}))
        sid = origen.get("session_id")
        if sid:
            hallado = next((a for a in agentes if a.get("session_id") == sid), None)
            if hallado:
                return hallado
        pane = origen.get("pane_id")
        return next((a for a in agentes if pane and a.get("pane_id") == pane), None)

    def al_descarte(self, origen: dict, motivo: str) -> None:
        if motivo not in TEXTOS or origen.get("via") == "mcp":
            # Los pedidos del MCP ya reciben el motivo en la Task o en colmena_estado_pedido.
            return
        clave = (origen.get("session_id") or origen.get("pane_id") or "", motivo)
        if not clave[0] or clave in self._pendientes:
            return
        self._pendientes[clave] = {"origen": dict(origen), "desde": self.reloj()}
        self._entregar_si_quieta(clave, self.tablero())

    def al_tablero(self, _prev, board: Optional[dict]) -> None:
        ahora = self.reloj()
        for clave, pend in list(self._pendientes.items()):
            if ahora - pend["desde"] >= VENCE_S:
                del self._pendientes[clave]
                log.info("aviso de pedido de pestaña vencido sin entregar (%s)", clave[1])
                continue
            self._entregar_si_quieta(clave, board)

    def _entregar_si_quieta(self, clave: tuple[str, str], board: Optional[dict]) -> None:
        agente = self._agente(board, self._pendientes[clave]["origen"])
        if not agente or agente.get("status") not in QUIETA or not agente.get("pane_id"):
            return
        # Si espera una respuesta de Ando, el aviso le llegaría como respuesta y le borraría la tarjeta.
        if agente.get("asks_user") or agente.get("pregunta_real") or agente.get("preguntas"):
            return
        pend = self._pendientes.pop(clave)
        self.spawn(self._enviar(agente["pane_id"], pend["origen"].get("nombre") or "", clave[1]))

    async def _enviar(self, pane: str, nombre: str, motivo: str) -> None:
        body = MensajeBody(id=f"aviso-{uuid.uuid4().hex}", pane_id=pane, texto=TEXTOS[motivo],
                           origen=ORIGEN, destino=nombre[:200])
        try:
            await self.mandar(body)
        except Exception as exc:
            log.info("no se pudo avisar a %s del pedido de pestaña (%s): %s", pane, motivo, type(exc).__name__)


VENCE_LIBRE_S = 1800.0
ORIGEN_LIBRE = "cursor-aviso"


class AvisoLibre:
    """Como AvisosOrigen, pero con un texto ya armado (el fin de un trabajador Cursor): se entrega cuando la
    sesión queda quieta y sin pregunta pendiente; si no pasa en VENCE_LIBRE_S, se tira. No se reintenta."""

    def __init__(self, mandar: Callable[[MensajeBody], Awaitable], tablero: Callable[[], Optional[dict]],
                 spawn: Callable, reloj: Callable[[], float] = time.monotonic, origen: str = ORIGEN_LIBRE):
        self.mandar = mandar
        self.tablero = tablero
        self.spawn = spawn
        self.reloj = reloj
        self.origen = origen
        self.al_entregar: Optional[Callable[[str], None]] = None
        self._pendientes: dict[str, dict] = {}

    def encolar(self, origen: dict, texto: str, aunque_pregunte: bool = False, silenciar_respuesta: bool = False) -> None:
        from .mensaje import MAX_TEXT

        destino = {k: origen.get(k) for k in ("session_id", "pane_id", "nombre") if isinstance(origen.get(k), str)}
        if not (destino.get("session_id") or destino.get("pane_id")) or not texto or len(texto) > MAX_TEXT:
            log.info("aviso libre descartado: sin destino o texto inválido")
            return
        clave = uuid.uuid4().hex
        self._pendientes[clave] = {"origen": destino, "texto": texto, "desde": self.reloj(),
                                   "aunque_pregunte": aunque_pregunte, "silenciar_respuesta": silenciar_respuesta}
        self._entregar_si_quieta(clave, self.tablero())

    def encolar_aunque_pregunte(self, origen: dict, texto: str) -> None:
        """Para el aviso de una sesión pedida: quien la pidió casi siempre termina esperando a Ando, así que
        su pregunta en el chat no lo frena. Un diálogo abierto en la terminal (status blocked) sí."""
        self.encolar(origen, texto, aunque_pregunte=True, silenciar_respuesta=True)

    def al_tablero(self, _prev, board: Optional[dict]) -> None:
        ahora = self.reloj()
        for clave, pend in list(self._pendientes.items()):
            if ahora - pend["desde"] >= VENCE_LIBRE_S:
                del self._pendientes[clave]
                log.info("aviso libre vencido sin entregar")
                continue
            self._entregar_si_quieta(clave, board)

    def _entregar_si_quieta(self, clave: str, board: Optional[dict]) -> None:
        agente = AvisosOrigen._agente(board, self._pendientes[clave]["origen"])
        if not agente or agente.get("status") not in QUIETA or not agente.get("pane_id"):
            return
        if not self._pendientes[clave].get("aunque_pregunte") and (
                agente.get("asks_user") or agente.get("pregunta_real") or agente.get("preguntas")):
            return
        pend = self._pendientes.pop(clave)
        # Si ya le preguntaba algo a Ando, el fin de turno puede ser de esa pregunta: no se silencia.
        con_pregunta = bool(agente.get("asks_user") or agente.get("pregunta_real") or agente.get("preguntas"))
        self.spawn(self._enviar(agente["pane_id"], pend, marcar=not con_pregunta))

    async def _enviar(self, pane: str, pend: dict, marcar: bool = True) -> None:
        body = MensajeBody(id=f"aviso-{uuid.uuid4().hex}", pane_id=pane, texto=pend["texto"], origen=self.origen,
                           destino=(pend["origen"].get("nombre") or "")[:200])
        try:
            await self.mandar(body)
            if marcar and pend.get("silenciar_respuesta") and self.al_entregar is not None:
                self.al_entregar(pane)
        except Exception as exc:
            log.info("no se pudo mandar el aviso a %s: %s", pane, type(exc).__name__)
