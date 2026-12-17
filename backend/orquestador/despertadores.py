"""Despertadores: un mensaje de una sola vez a una sesión viva, a una hora, en N minutos o cuando pasa algo.

Persisten en `despertadores.json`, así que sobreviven a un reinicio. Un solo bucle asyncio duerme hasta el próximo
vencimiento (siesta máxima de 15 min y chequeo contra el reloj de pared, al despertar, por si la notebook se suspendió). Los de evento
(termina una sesión, termina un pipeline) no tienen temporizador: los dispara quien ve el evento.

La entrega no hace polling: si la sesión trabaja, queda «por entregar» y sale con su próximo Stop. Un despertador
nunca abre sesiones, ni corre comandos, ni aprueba permisos: solo escribe un mensaje.
"""
import asyncio
import json
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from datetime import time as hora_del_dia
from pathlib import Path
from typing import Awaitable, Callable, Optional
from zoneinfo import ZoneInfo

from .almacen import apartar_roto, leer_json, private_write
from .dominio import PREFIJO_PEDIDO, TraspasoError

log = logging.getLogger(__name__)


def _a_local(naive: datetime, ref: datetime) -> datetime:
    """Instante de una hora de pared local. Hora inexistente: se corre a la válida siguiente; repetida: la primera."""
    zona = ref.tzinfo
    if isinstance(zona, ZoneInfo):
        return naive.replace(tzinfo=zona, fold=0).astimezone(timezone.utc).astimezone(zona)
    return naive.astimezone()


ESTADO_FILE = "despertadores.json"
MAX_TEXTO = 3800
A_TIEMPO = 10 * 60
SIESTA_MAX = 900
MAX_POR_SESION = 5
MAX_TOTAL = 30
MAX_TERMINADOS = 100
MIN_EN, MAX_EN = 1, 720
VENCE_EVENTO = 24 * 3600
VIVOS = ("pendiente", "por_entregar")
TERMINADOS = ("entregado", "cancelado", "sin_destino", "vencido", "salteado", "fallido", "incierto")
# Lo que devuelve `estado_de` mientras el tablero no tiene su primer snapshot: no se sabe si la sesión está.
SIN_TABLERO = "sin_tablero"
REINTENTOS = (30, 120)  # espera antes del 2.º y 3.º intento; el 3.º que falla deja el despertador «fallido»
MAX_INTENTOS = len(REINTENTOS) + 1
ESPERA_BLOQUEO = 600
ESPERA_SIN_TABLERO = 5
TIPOS = ("hora", "en", "sesion_termina", "pipeline_termina")
RESULTADOS = {"ok": "pasó", "fallo": "falló", "cancelado": "se canceló"}
PREFIJO_PROPIO = "Despertador que programaste vos: "
_HORA_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")
_MR_RE = re.compile(r"^(\d{1,12}):(\d{1,9})$")
_PANE_RE = re.compile(r"^[A-Za-z0-9:_%.-]{1,64}$")
_IDENT_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")

Mandar = Callable[[str, str, str], Awaitable[None]]
Avisar = Callable[[str, str, str], Awaitable[None]]


class DespertadorError(Exception):
    def __init__(self, codigo: str, mensaje: str):
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje


def _invalido(mensaje: str) -> DespertadorError:
    return DespertadorError("argumentos_invalidos", mensaje)


def limpiar_texto(texto) -> str:
    if not isinstance(texto, str):
        raise _invalido("El texto tiene que ser un texto.")
    t = texto.replace("\r\n", "\n").strip()
    if not 1 <= len(t) <= MAX_TEXTO:
        raise _invalido(f"El texto tiene que tener entre 1 y {MAX_TEXTO} caracteres.")
    if _CONTROL_RE.search(t):
        raise _invalido("El texto tiene caracteres de control.")
    return " ".join(t.split())


def validar_disparo(disparo) -> dict:
    if not isinstance(disparo, dict) or disparo.get("tipo") not in TIPOS:
        raise _invalido("El disparo no es válido.")
    tipo = disparo["tipo"]
    if tipo == "en":
        m = disparo.get("minutos")
        if isinstance(m, bool) or not isinstance(m, int) or not MIN_EN <= m <= MAX_EN:
            raise _invalido(f"Los minutos van de {MIN_EN} a {MAX_EN}.")
        return {"tipo": tipo, "minutos": m}
    if tipo == "hora":
        h = disparo.get("hora")
        found = _HORA_RE.match(h.strip()) if isinstance(h, str) else None
        if not found:
            raise _invalido("La hora va como HH:MM.")
        return {"tipo": tipo, "hora": f"{int(found[1]):02d}:{found[2]}"}
    if tipo == "sesion_termina":
        s = disparo.get("sesion")
        if not isinstance(s, str) or not _PANE_RE.match(s.strip()):
            raise _invalido("La sesión no es válida.")
        out = {"tipo": tipo, "sesion": s.strip()}
        nombre = disparo.get("nombre")
        if isinstance(nombre, str) and nombre.strip():
            out["nombre"] = " ".join(nombre.split())[:120]
        return out
    mr = disparo.get("mr")
    if not isinstance(mr, str) or not _MR_RE.match(mr.strip()):
        raise _invalido("El MR va como proyecto:iid.")
    return {"tipo": tipo, "mr": mr.strip()}


def describir_disparo(disparo: dict) -> str:
    """El disparo en palabras, para la tarjeta del pedido y el aviso: «a las 09:30», «en 30 min»…"""
    tipo = (disparo or {}).get("tipo")
    if tipo == "hora":
        return f"a las {disparo.get('hora')}"
    if tipo == "en":
        return f"en {disparo.get('minutos')} min"
    if tipo == "sesion_termina":
        return f"cuando termine {disparo.get('nombre') or disparo.get('sesion')}"
    if tipo == "pipeline_termina":
        return f"cuando termine el pipeline del MR !{str(disparo.get('mr') or '').split(':')[-1]}"
    return ""


def cuando_texto(d: dict, zona=None) -> str:
    disparo = d.get("disparo") or {}
    tipo = disparo.get("tipo")
    if tipo in ("hora", "en"):
        vence = d.get("vence")
        if not vence:
            return ""
        momento = datetime.fromtimestamp(vence, tz=zona) if zona else datetime.fromtimestamp(vence).astimezone()
        return momento.strftime("%H:%M")
    if tipo == "sesion_termina":
        return f"al terminar {disparo.get('nombre') or disparo.get('sesion') or 'la sesión'}"
    if tipo == "pipeline_termina":
        return f"al terminar !{str(disparo.get('mr') or '').split(':')[-1]}"
    return ""


class FiltroStop:
    """Reconoce el fin de turno del hilo principal entre los avisos de `EstadoSesiones`: un Stop que dejó la sesión
    en `done` con un `stop_en` nuevo. Los eventos de subagentes no mueven `stop_en`."""

    def __init__(self, estados) -> None:
        self.estados = estados
        self._ultimo: dict[str, float] = {}

    def es_fin_de_turno(self, pane: str, evento: str) -> bool:
        if evento != "Stop":
            return False
        reg = self.estados.estado_de(pane)
        if reg is None or reg.principal != "done" or reg.stop_en is None:
            return False
        if self._ultimo.get(pane) == reg.stop_en:
            return False
        self._ultimo[pane] = reg.stop_en
        if len(self._ultimo) > 500:
            self._ultimo.pop(next(iter(self._ultimo)))
        return True


class Despertadores:
    def __init__(self, directorio, *, mandar: Mandar, estado_de: Callable[[str], Optional[str]],
                 avisar: Optional[Avisar] = None, emit: Callable[[], None] = lambda: None,
                 ahora: Callable[[], datetime] = lambda: datetime.now().astimezone(),
                 destino_prohibido: Callable[[str], Optional[str]] = lambda pane: None,
                 actividad_desde: Callable[[str, float], bool] = lambda pane, desde: False):
        self.dir = Path(directorio)
        self.mandar = mandar
        self.estado_de = estado_de
        self.destino_prohibido = destino_prohibido
        self.actividad_desde = actividad_desde
        self.avisar = avisar
        self.emit = emit
        self._ahora = ahora
        self._evento: Optional[asyncio.Event] = None
        self._entregando: set[str] = set()
        self._items: list[dict] = self._cargar()

    # ---------- persistencia ----------

    def _cargar(self) -> list[dict]:
        data = leer_json(self.dir / ESTADO_FILE, dict, tragar_oserror=True)
        if data is None:
            return []
        if not isinstance(data.get("items"), list):
            apartar_roto(self.dir / ESTADO_FILE, "sin lista de items")
            return []
        out = []
        for it in data["items"]:
            if not isinstance(it, dict) or not isinstance(it.get("id"), str):
                continue
            try:
                it["disparo"] = validar_disparo(it.get("disparo"))
            except DespertadorError:
                continue
            destino = it.get("destino")
            if not isinstance(destino, dict) or not isinstance(destino.get("pane_id"), str) \
                    or not _PANE_RE.match(destino["pane_id"]):
                continue
            desde = it.get("cancelar_si_actividad_desde")
            if isinstance(desde, bool) or not isinstance(desde, (int, float)):
                it.pop("cancelar_si_actividad_desde", None)
            if it.get("estado") in VIVOS + TERMINADOS and isinstance(it.get("texto"), str):
                out.append(it)
        return out

    def _guardar(self) -> None:
        vivos = [d for d in self._items if d["estado"] in VIVOS]
        terminados = [d for d in self._items if d["estado"] not in VIVOS][-MAX_TERMINADOS:]
        self._items = [d for d in self._items if d in vivos or d in terminados]
        try:
            self.dir.mkdir(parents=True, exist_ok=True)
            private_write(self.dir / ESTADO_FILE, json.dumps({"v": 1, "items": self._items}, ensure_ascii=False))
        except OSError as exc:
            log.warning("no pude guardar los despertadores: %s", type(exc).__name__)

    def _cambio(self) -> None:
        self._guardar()
        if self._evento is not None:
            self._evento.set()
        try:
            self.emit()
        except Exception:
            log.warning("emit de despertadores falló", exc_info=True)

    # ---------- lectura ----------

    def _publico(self, d: dict) -> dict:
        return {**d, "cuando_texto": cuando_texto(d, self._ahora().tzinfo)}

    def get(self, did: str) -> Optional[dict]:
        d = next((x for x in self._items if x["id"] == did), None)
        return self._publico(d) if d else None

    def listar(self, *, pane: Optional[str] = None, origen_pane: Optional[str] = None) -> list[dict]:
        out = []
        for d in reversed(self._items):
            if pane and d["destino"]["pane_id"] != pane:
                continue
            if origen_pane and (d.get("origen") or {}).get("pane_id") != origen_pane:
                continue
            out.append(self._publico(d))
        return out

    # ---------- crear y cancelar ----------

    def _vence(self, disparo: dict) -> Optional[int]:
        ahora = self._ahora()
        if disparo["tipo"] == "en":
            return int((ahora + timedelta(minutes=disparo["minutos"])).timestamp())
        if disparo["tipo"] == "hora":
            h, m = (int(x) for x in disparo["hora"].split(":"))
            dia = ahora.date()
            for _ in range(3):
                candidato = _a_local(datetime.combine(dia, hora_del_dia(h, m)), ahora)
                if candidato > ahora:
                    return int(candidato.timestamp())
                dia += timedelta(days=1)
            raise _invalido("La hora no es válida.")
        return None

    def crear(self, *, destino: dict, texto: str, disparo: dict, origen: dict, ident: Optional[str] = None,
              cancelar_si_actividad_desde: Optional[int] = None) -> dict:
        if ident is not None and _IDENT_RE.match(ident):
            previo = next((d for d in self._items if d.get("ident") == ident), None)
            if previo is not None:
                return self._publico(previo)
        pane = destino.get("pane_id") if isinstance(destino, dict) else None
        if not isinstance(pane, str) or not _PANE_RE.match(pane):
            raise _invalido("La sesión destino no es válida.")
        motivo = self.destino_prohibido(pane)
        if motivo:
            raise DespertadorError("destino_protegido", motivo)
        limpio = limpiar_texto(texto)
        disparo = validar_disparo(disparo)
        vivos = [d for d in self._items if d["estado"] in VIVOS]
        if len(vivos) >= MAX_TOTAL or sum(1 for d in vivos if d["destino"]["pane_id"] == pane) >= MAX_POR_SESION:
            raise DespertadorError("tope", "Hay demasiados despertadores pendientes.")
        ahora = int(self._ahora().timestamp())
        quien = {"tipo": "sesion" if origen.get("tipo") == "sesion" else "ando"}
        if quien["tipo"] == "sesion":
            quien.update(pane_id=str(origen.get("pane_id") or "")[:64], nombre=str(origen.get("nombre") or "")[:120])
        d = {
            "id": secrets.token_hex(16), "destino": {"pane_id": pane, "nombre": str(destino.get("nombre") or pane)[:120]},
            "texto": limpio, "disparo": disparo, "origen": quien, "estado": "pendiente", "creado": ahora,
            "vence": self._vence(disparo), "vence_evento": None, "entregado": None, "avisado_bloqueo": False,
        }
        if d["vence"] is None:
            d["vence_evento"] = ahora + VENCE_EVENTO
        if ident is not None and _IDENT_RE.match(ident):
            d["ident"] = ident
        if cancelar_si_actividad_desde is not None:
            d["cancelar_si_actividad_desde"] = int(cancelar_si_actividad_desde)
        self._items.append(d)
        self._cambio()
        return self._publico(d)

    def cancelar(self, did: str, *, origen_pane: Optional[str] = None) -> dict:
        d = next((x for x in self._items if x["id"] == did), None)
        if d is None or (origen_pane is not None and (d.get("origen") or {}).get("pane_id") != origen_pane):
            raise DespertadorError("no_encontrada", "No hay un despertador tuyo con ese id.")
        if d["estado"] in VIVOS:
            d["estado"] = "cancelado"
            self._cambio()
        return self._publico(d)

    # ---------- entrega ----------

    def _texto_final(self, d: dict, extra: str = "") -> str:
        origen = d.get("origen") or {}
        prefijo = ""
        if origen.get("tipo") == "sesion":
            prefijo = PREFIJO_PROPIO if origen.get("pane_id") == d["destino"]["pane_id"] else PREFIJO_PEDIDO
        cuerpo = f"{extra} {d['texto']}" if extra else d["texto"]
        return (prefijo + cuerpo)[:4000]

    async def _aviso(self, titulo: str, cuerpo: str, pane: str) -> None:
        if self.avisar is None:
            return
        try:
            await self.avisar(titulo, cuerpo, pane)
        except Exception as exc:
            log.warning("no pude avisar el despertador: %s", type(exc).__name__)

    def _terminar(self, d: dict, estado: str) -> None:
        d["estado"] = estado
        d.pop("reintentar_desde", None)
        self._cambio()

    def _esperar(self, d: dict, segundos: int) -> None:
        ahora = int(self._ahora().timestamp())
        d["estado"] = "por_entregar"
        d.setdefault("por_entregar_desde", ahora)
        d["reintentar_desde"] = ahora + segundos
        self._cambio()

    async def _fallo(self, d: dict, motivo: str) -> None:
        nombre = d["destino"].get("nombre") or d["destino"]["pane_id"]
        self._terminar(d, "fallido")
        await self._aviso("Falló un despertador", f"No pude despertar a «{nombre}»: {motivo}", d["destino"]["pane_id"])

    async def _rechazo(self, d: dict, exc: Exception) -> None:
        """Clasifica por qué no salió: definitivo (no se reintenta), incierto, bloqueo o transitorio con espera."""
        pane = d["destino"]["pane_id"]
        nombre = d["destino"].get("nombre") or pane
        status = getattr(exc, "status", None)
        detalle = str(getattr(exc, "detail", "") or "")
        if status == 404:
            self._terminar(d, "sin_destino")
            await self._aviso("Un despertador no tiene a quién despertar", f"«{nombre}» ya no está abierta.", pane)
        elif status == 409 and detalle.startswith("Ya se mandó"):
            d["entregado"] = int(self._ahora().timestamp())
            self._terminar(d, "entregado")
        elif status == 409 and detalle.startswith("Puede que ese mensaje ya haya llegado"):
            self._terminar(d, "incierto")
            await self._aviso("Un despertador puede haber llegado o no",
                              f"Mirá «{nombre}»: si no le llegó, programalo de nuevo.", pane)
        elif status == 409 and "aprobación" in detalle:
            primera = not d.get("avisado_bloqueo")
            d["avisado_bloqueo"] = True
            self._esperar(d, ESPERA_BLOQUEO)
            if primera:
                await self._aviso("Despertador en espera",
                                  f"El despertador de «{nombre}» está esperando que resuelvas la aprobación.", pane)
        elif status in (400, 403, 422):
            await self._fallo(d, detalle[:200] or "la sesión no acepta mensajes")
        else:
            d["intentos"] = int(d.get("intentos") or 0) + 1
            if d["intentos"] >= MAX_INTENTOS:
                await self._fallo(d, f"probé {d['intentos']} veces y no salió.")
            else:
                self._esperar(d, REINTENTOS[d["intentos"] - 1])

    async def _entregar(self, d: dict, extra: str = "") -> None:
        if d["id"] in self._entregando or d["estado"] not in VIVOS:
            return
        pane = d["destino"]["pane_id"]
        nombre = d["destino"].get("nombre") or pane
        desde = d.get("cancelar_si_actividad_desde")
        if desde is not None and self.actividad_desde(pane, desde):
            d["motivo"] = "actividad"
            self._terminar(d, "cancelado")  # Ando ya retomó la sesión: el «seguí» llegaría después de su turno
            return
        estado = self.estado_de(pane)
        if estado == SIN_TABLERO:
            return  # todavía no se sabe si la sesión está: el próximo tick vuelve a probar
        if extra:
            d["extra"] = extra[:300]
        if estado is None:
            self._terminar(d, "sin_destino")
            await self._aviso("Un despertador no tiene a quién despertar", f"«{nombre}» ya no está abierta.", pane)
            return
        if estado in ("working", "blocked"):
            d["estado"] = "por_entregar"
            d.setdefault("por_entregar_desde", int(self._ahora().timestamp()))
            if estado == "blocked" and not d.get("avisado_bloqueo"):
                d["avisado_bloqueo"] = True
                self._cambio()
                await self._aviso("Despertador en espera",
                                  f"El despertador de «{nombre}» está esperando que resuelvas la aprobación.", pane)
                return
            self._cambio()
            return
        self._entregando.add(d["id"])
        try:
            # Ident estable: si un intento anterior llegó, MensajeService responde «Ya se mandó» y no se duplica.
            await self.mandar(pane, self._texto_final(d, d.get("extra") or ""), f"dsp-{d['id'][:24]}")
        except Exception as exc:
            if not isinstance(exc, TraspasoError):
                log.warning("despertador %s: no pude mandar (%s)", d["id"][:8], type(exc).__name__)
            await self._rechazo(d, exc)
            return
        finally:
            self._entregando.discard(d["id"])
        d["entregado"] = int(self._ahora().timestamp())
        self._terminar(d, "entregado")

    async def al_stop(self, pane: str) -> None:
        """Stop del hilo principal de `pane`: sale lo que esperaba por ella y lo que esperaba que termine."""
        for d in list(self._items):
            if d["estado"] == "por_entregar" and d["destino"]["pane_id"] == pane:
                await self._entregar(d)
            elif d["estado"] == "pendiente" and d["disparo"]["tipo"] == "sesion_termina" \
                    and d["disparo"]["sesion"] == pane:
                await self._entregar(d)

    async def pipeline_termino(self, ref: str, resultado: str) -> None:
        iid = ref.split(":")[-1]
        extra = f"El pipeline del MR !{iid} terminó: {RESULTADOS.get(resultado, resultado)}."
        for d in list(self._items):
            if d["estado"] == "pendiente" and d["disparo"]["tipo"] == "pipeline_termina" and d["disparo"]["mr"] == ref:
                await self._entregar(d, extra)

    # ---------- bucle ----------

    async def tick(self) -> None:
        ahora = int(self._ahora().timestamp())
        for d in list(self._items):
            if d["estado"] == "pendiente" and d.get("vence_evento") and ahora >= d["vence_evento"]:
                self._terminar(d, "vencido")
                continue
            if d["estado"] == "por_entregar":
                if ahora - int(d.get("por_entregar_desde") or ahora) > VENCE_EVENTO:
                    self._terminar(d, "vencido")
                    nombre = d["destino"].get("nombre") or d["destino"]["pane_id"]
                    await self._aviso("Venció un despertador", f"«{nombre}» estuvo ocupada un día entero y no salió.",
                                      d["destino"]["pane_id"])
                elif int(d.get("reintentar_desde") or 0) <= ahora \
                        and self.estado_de(d["destino"]["pane_id"]) in ("idle", "done", "unknown", None):
                    await self._entregar(d)
                continue
            if d["estado"] != "pendiente" or d.get("vence") is None or d["vence"] > ahora:
                continue
            if ahora - d["vence"] > A_TIEMPO:
                self._terminar(d, "salteado")
                nombre = d["destino"].get("nombre") or d["destino"]["pane_id"]
                await self._aviso("Se salteó un despertador",
                                  f"El de «{nombre}» era para las {cuando_texto(d, self._ahora().tzinfo)} y la notebook estaba apagada o "
                                  "suspendida.", d["destino"]["pane_id"])
                continue
            await self._entregar(d)

    def _espera(self) -> float:
        ahora = self._ahora().timestamp()
        pendientes = [d for d in self._items if d["estado"] == "pendiente"]
        proximas = [d["vence"] for d in pendientes if d.get("vence")]
        proximas += [d["vence_evento"] for d in pendientes if d.get("vence_evento")]
        for d in self._items:
            if d["estado"] == "por_entregar":
                # Un reintento vencido no despierta al bucle: si la sesión sigue ocupada, sale con su Stop.
                reintento = int(d.get("reintentar_desde") or 0)
                if reintento > ahora:
                    proximas.append(reintento)
                proximas.append(int(d.get("por_entregar_desde") or ahora) + VENCE_EVENTO)
        if any(self.estado_de(d["destino"]["pane_id"]) == SIN_TABLERO for d in self._items if d["estado"] in VIVOS):
            proximas.append(ahora + ESPERA_SIN_TABLERO)
        if not proximas:
            return SIESTA_MAX
        return max(1.0, min(min(proximas) - ahora, SIESTA_MAX))

    async def bucle(self) -> None:
        self._evento = asyncio.Event()
        while True:
            try:
                await self.tick()
            except Exception as exc:
                log.warning("el bucle de despertadores falló: %s", type(exc).__name__)
            # Los cambios que hizo el propio tick no lo despiertan: solo los de afuera (crear, cancelar, un Stop).
            self._evento.clear()
            try:
                await asyncio.wait_for(self._evento.wait(), timeout=self._espera())
            except asyncio.TimeoutError:
                pass
