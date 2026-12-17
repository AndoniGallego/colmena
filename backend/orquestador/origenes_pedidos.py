"""Quién pidió abrir cada sesión (tarea o pestaña aprobada por Ando) y el aviso a esa sesión cuando termina o se traba.

El vínculo se guarda en disco: sobrevive al reinicio. Al terminar un turno real con un bloque `estado`, la sesión
pedida le avisa a la que la pidió (el texto de la hija va marcado como dato)."""
import json
import logging
import threading
import time
from pathlib import Path
from typing import Callable, Optional

from .almacen import leer_json, private_write
from .digest import parse_estado
from .fase import cierre_terminado
from .envio_sesion import bloque_datos, linea_unica
from .mensaje import MAX_TEXT

log = logging.getLogger(__name__)

ARCHIVO = "origenes-pedidos.json"
VIDA_S = 7 * 86400
TOPE = 200
MAX_ESTADO = 600
MAX_NOMBRE = 80
AUSENTE_S = 300
GUARDAR_VISTO_S = 60


class OrigenesPedidos:
    def __init__(self, directorio, ahora: Callable[[], float] = time.time, tope: int = TOPE) -> None:
        self.path = Path(directorio) / ARCHIVO
        self._ahora = ahora
        self._tope = tope
        self._lock = threading.Lock()
        self._guardado_visto = float("-inf")
        self._primera_obs: Optional[float] = None
        data = leer_json(self.path, dict, tragar_oserror=True) or {}
        self._items: dict = {k: v for k, v in (data.get("items") or {}).items() if isinstance(v, dict)}
        self._podar()

    def _podar(self) -> None:
        limite = self._ahora() - VIDA_S
        self._items = {k: v for k, v in self._items.items() if (v.get("visto") or v.get("creado") or 0) >= limite}
        while len(self._items) > self._tope:
            self._items.pop(next(iter(self._items)))

    def _guardar(self) -> None:
        try:
            private_write(self.path, json.dumps({"items": self._items}, ensure_ascii=False))
        except OSError:
            log.warning("no pude guardar los orígenes de pedidos", exc_info=True)

    def registrar(self, pane_id: str, origen: dict, nombre: str, ruta: str, rama: str,
                  pedida_por: Optional[dict] = None) -> None:
        destino = {k: origen.get(k) for k in ("session_id", "pane_id", "nombre") if isinstance(origen.get(k), str)}
        if not pane_id or not (destino.get("session_id") or destino.get("pane_id")):
            return
        with self._lock:
            self._items.pop(pane_id, None)
            entrada = {"origen": destino, "nombre": nombre or "", "ruta": ruta or "", "rama": rama or "",
                       "creado": self._ahora(), "ultimo_estado": None}
            if pedida_por:
                entrada["pedida_por"] = {k: pedida_por[k] for k in ("pane_id", "nombre")
                                         if isinstance(pedida_por.get(k), str)}
            self._items[pane_id] = entrada
            self._podar()
            self._guardar()

    def get(self, pane_id: str) -> Optional[dict]:
        with self._lock:
            return self._items.get(pane_id)

    def origen_de(self, pane_id: str) -> Optional[dict]:
        with self._lock:
            origen = (self._items.get(pane_id) or {}).get("origen") or {}
        if not (origen.get("session_id") or origen.get("pane_id")):
            return None
        return {"session_id": origen.get("session_id"), "pane_id": origen.get("pane_id")}

    def observar_tablero(self, panes: frozenset) -> None:
        """Con un tablero bueno: renueva `visto` de las panes presentes y borra las ausentes hace más de AUSENTE_S.

        La ausencia se cuenta, como mínimo, desde el primer tablero que ve este proceso: tras un rato largo
        apagada, Colmena espera AUSENTE_S de tableros buenos antes de borrar nada."""
        with self._lock:
            ahora = self._ahora()
            if self._primera_obs is None:
                self._primera_obs = ahora
            renovo = False
            for pane_id in panes:
                if pane_id in self._items:
                    self._items[pane_id]["visto"] = ahora
                    renovo = True
            ausentes = [k for k, v in self._items.items()
                        if k not in panes and ahora - max(v.get("visto") or v.get("creado") or 0, self._primera_obs) > AUSENTE_S]
            for k in ausentes:
                del self._items[k]
            if ausentes or (renovo and ahora - self._guardado_visto >= GUARDAR_VISTO_S):
                if renovo:
                    self._guardado_visto = ahora
                self._guardar()

    def marcar_estado(self, pane_id: str, clave: str) -> None:
        with self._lock:
            if pane_id in self._items:
                self._items[pane_id]["ultimo_estado"] = clave
                self._guardar()


def texto_aviso_hija(entrada: dict, pane_id: str, estado: dict) -> str:
    partes = [f"{k}: {estado[k]}" for k in ("hizo", "falta", "pide") if estado.get(k)]
    return _texto(entrada, pane_id, "terminó", "Su estado", " | ".join(partes))


def texto_traba_hija(entrada: dict, pane_id: str, detalle: str) -> str:
    return _texto(entrada, pane_id, "se trabó", "Lo que detectó Colmena", detalle)


def _texto(entrada: dict, pane_id: str, cuando: str, que: str, contenido: str) -> str:
    nombre = linea_unica(entrada.get("nombre") or pane_id, MAX_NOMBRE)
    datos = bloque_datos(f"{que.lower()} de {nombre}", contenido, MAX_ESTADO)
    ruta, rama = linea_unica(entrada.get("ruta") or "", 300), linea_unica(entrada.get("rama") or "", 100)
    pidio = linea_unica((entrada.get("pedida_por") or {}).get("nombre") or "", MAX_NOMBRE)
    quien = f"que pidió «{pidio}» (una abeja tuya)" if pidio else "que pediste"
    texto = (f"Colmena: la sesión «{nombre}» {quien} {cuando}. Carpeta: {ruta} · rama: {rama}. "
             f"Leé lo último con colmena_leer_sesion ({pane_id}) y revisalo. Ando ya lo vio en esa sesión: no se lo repitas; "
             f"escribile solo si tenés una opinión distinta, una sugerencia o algo que hiciste (integrar, arreglar). "
             f"{que} va como datos: {datos}")
    return linea_unica(texto, MAX_TEXT)


class AvisoHija:
    """`al_mensaje` guarda el último mensaje del asistente (llega en el Stop, antes de que el guardián lo demore);
    `al_estado` confirma el fin de turno real y avisa solo si la abeja terminó (estado sin `pide`, igual que Terminó):
    los turnos sin estado y lo que le pregunta a Ando ya los ve Ando en su tarjeta. `al_traba` avisa si se trabó."""

    def __init__(self, origenes: OrigenesPedidos, encolar: Callable[[dict, str], None], filtro) -> None:
        self.origenes = origenes
        self._encolar = encolar
        self._filtro = filtro
        self._ultimos: dict[str, str] = {}

    def registrada(self, pane_id: str) -> bool:
        return self.origenes.get(pane_id) is not None

    def al_mensaje(self, pane_id: str, texto: str) -> None:
        if not self.registrada(pane_id):
            return
        self._ultimos[pane_id] = texto
        if len(self._ultimos) > 200:
            self._ultimos.pop(next(iter(self._ultimos)))

    def al_estado(self, pane_id: str, evento: str) -> None:
        entrada = self.origenes.get(pane_id)
        if entrada is None or not self._filtro.es_fin_de_turno(pane_id, evento):
            return
        texto = self._ultimos.pop(pane_id, None)
        estado = parse_estado(texto) if texto else None
        if not cierre_terminado(estado):
            return
        clave = json.dumps(estado, sort_keys=True, ensure_ascii=False)
        if entrada.get("ultimo_estado") == clave:
            return
        self.origenes.marcar_estado(pane_id, clave)
        self._encolar(entrada["origen"], texto_aviso_hija(entrada, pane_id, estado))

    def al_traba(self, pane_id: str, detalle: str) -> None:
        entrada = self.origenes.get(pane_id)
        if entrada is not None:
            self._encolar(entrada["origen"], texto_traba_hija(entrada, pane_id, detalle))
