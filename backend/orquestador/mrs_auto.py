"""La novedad de un MR propio (pipeline fallido, comentario nuevo, conflictos) va sola a la sesión del MR.

Un solo aviso a Ando por novedad, que dice lo que se hizo. Tope de envíos por (MR, tipo) para no entrar en bucles;
si la sesión está trabajando, el envío queda para su Stop."""
import logging
import time
from typing import Awaitable, Callable, Optional

from .mrs import MENSAJE_CONFLICTO, TOPE_ENVIOS, VENTANA_TOPE, Evento, GitlabError, SesionOcupada, parse_ref

log = logging.getLogger(__name__)

AUTOMATICOS = frozenset({"pipeline", "comentario", "conflicto"})
MAX_DIFERIDOS = 20
OCUPADA = ("working", "blocked")

MENSAJE_PIPELINE_NUEVA = ("Colmena: falló el pipeline del MR !{iid}. Mirá en GitLab el job que falló, buscá la causa y "
                          "arreglala en esta rama; si no viene del cambio (runner, flaky), contámelo. "
                          "Avisame antes del push.")
MENSAJE_COMENTARIO_NUEVA = ("Colmena: hay comentarios nuevos en el MR !{iid}. Leelos en GitLab y evaluá si "
                            "corresponden: si sí, corregilo en esta rama; si no, contame por qué antes de responder. "
                            "Avisame antes del push.")


class EnvioAutomatico:
    def __init__(self, mrs, *, avisar_mr: Callable[..., Awaitable],
                 pedir_sesion: Optional[Callable[[str, str], Awaitable[Optional[str]]]] = None,
                 clock: Callable[[], float] = time.time):
        self.mrs = mrs
        self.avisar_mr = avisar_mr
        self.pedir_sesion = pedir_sesion
        self.clock = clock
        self._diferidos: dict[str, list[tuple]] = {}

    # ---------- entrada ----------
    async def manejar(self, ev: Evento) -> str:
        if ev.rol != "autor" or ev.tipo not in AUTOMATICOS:
            await self._avisar(ev)
            return "aviso"
        pid, iid = parse_ref(ev.ref)
        envios = await self._envios(ev, pid, iid)
        if not envios:
            await self._avisar(ev)
            return "aviso"
        callar = ev.tipo == "comentario" and ev.datos.get("bot") is True
        if ev.ref in self.mrs.estado.get("pausas", {}):
            await self._avisar(ev, callar=callar)
            return "pausado"
        destinos = await self.mrs.destinos(pid, iid)
        sid = destinos.get("sugerida")
        if not sid:
            pedido = None
            if self.pedir_sesion is not None:
                try:
                    pedido = await self.pedir_sesion(ev.ref, self._mensaje_nueva(ev, iid))
                except Exception as exc:
                    log.warning("pedido de sesión para el MR falló: %s", type(exc).__name__)
            sufijo = "tocá para abrir una sesión en la rama" if pedido else "no hay copia local de este repo"
            # Con pedido, Ando tiene que aprobarlo: es urgente aunque lo haya dicho un bot.
            await self._avisar(ev, sufijo, callar=callar and not pedido, urgente=True if pedido else None)
            return "sin_sesion"
        if not self._cupo(ev):
            await self._avisar(ev, f"no se lo mandé, ya van {TOPE_ENVIOS}", callar=callar)
            return "tope"
        sesion = next((s for s in destinos.get("sesiones", []) if s.get("session_id") == sid), {})
        nombre = sesion.get("nombre") or "la sesión"
        if sesion.get("status") in OCUPADA:
            self._diferir(sid, envios)
            await self._avisar(ev, f"se lo paso a {nombre} cuando termine", delegado=True)
            return "diferido"
        pendientes = []
        for envio in envios:
            try:
                await self._mandar(envio, sid)
            except SesionOcupada:
                pendientes.append(envio)
            except GitlabError as exc:
                if exc.status == 409:
                    log.info("envío automático del MR %s descartado: %s", ev.ref, exc.detail)
                    continue
                log.info("envío automático del MR %s: %s", ev.ref, exc.detail)
                await self._avisar(ev)
                return "error"
            except Exception as exc:
                log.warning("envío automático del MR %s falló: %s", ev.ref, type(exc).__name__)
                await self._avisar(ev)
                return "error"
        if pendientes:
            self._diferir(sid, pendientes)
            await self._avisar(ev, f"se lo paso a {nombre} cuando termine", delegado=True)
            return "diferido"
        await self._avisar(ev, f"se lo pasé a {nombre}", delegado=True)
        return "mandado"

    async def al_stop(self, session_id: str) -> None:
        cola = self._diferidos.pop(session_id, [])
        for i, envio in enumerate(cola):
            try:
                await self._mandar(envio, session_id)
            except SesionOcupada as exc:
                log.info("envío diferido del MR: %s", exc.detail)
                self._diferir(session_id, cola[i:])
                return
            except GitlabError as exc:
                log.info("envío diferido del MR descartado: %s", exc.detail)
            except Exception as exc:
                log.warning("envío diferido del MR falló: %s", type(exc).__name__)

    def pendientes_de(self, session_id: str) -> list:
        return list(self._diferidos.get(session_id, []))

    # ---------- piezas ----------
    async def _envios(self, ev: Evento, pid: int, iid: int) -> list[tuple]:
        if ev.tipo == "pipeline":
            try:
                job = await self.mrs.primer_job_fallido(pid, ev.datos.get("pipeline_id") or 0)
            except GitlabError as exc:
                log.info("jobs del pipeline %s: %s", ev.ref, exc.detail)
                return []
            return [("job", pid, iid, int(job["id"]))] if job else []
        if ev.tipo == "comentario":
            return [("hilo", pid, iid, h, int(desde)) for h, desde in (ev.datos.get("hilos") or {}).items()]
        return [("conflicto", pid, iid)]

    async def _mandar(self, envio: tuple, sid: str) -> None:
        tipo, pid, iid, *resto = envio
        if tipo == "job":
            await self.mrs.mandar_job(pid, iid, resto[0], sid)
        elif tipo == "hilo":
            await self.mrs.mandar_hilo(pid, iid, resto[0], sid, desde_nota=resto[1])
        else:
            await self.mrs.mandar_conflicto(pid, iid, sid)

    def _diferir(self, sid: str, envios: list[tuple]) -> None:
        cola = self._diferidos.setdefault(sid, [])
        for envio in envios:
            if envio not in cola:
                cola.append(envio)
        del cola[:-MAX_DIFERIDOS]

    def _cupo(self, ev: Evento) -> bool:
        ahora = int(self.clock())
        todos = self.mrs.estado.setdefault("auto_envios", {})
        for k in [k for k, v in todos.items() if not any(ahora - t < VENTANA_TOPE for t in v)]:
            del todos[k]
        clave = f"{ev.ref}|{ev.tipo}"
        recientes = [t for t in todos.get(clave, []) if ahora - t < VENTANA_TOPE]
        if len(recientes) >= TOPE_ENVIOS:
            return False
        todos[clave] = recientes + [ahora]
        self.mrs._save()
        return True

    @staticmethod
    def _mensaje_nueva(ev: Evento, iid: int) -> str:
        if ev.tipo == "conflicto":
            return MENSAJE_CONFLICTO.format(iid=iid, target=ev.datos.get("target") or "la rama destino")
        if ev.tipo == "pipeline":
            return MENSAJE_PIPELINE_NUEVA.format(iid=iid)
        return MENSAJE_COMENTARIO_NUEVA.format(iid=iid)

    @staticmethod
    def _urgente(ev: Evento, delegado: bool) -> bool:
        """Necesita a Ando: no si ya lo atiende una sesión, ni una aprobación, ni lo que dijo un bot."""
        if delegado or ev.tipo == "aprobacion":
            return False
        return not (ev.tipo == "comentario" and ev.datos.get("bot") is True)

    async def _avisar(self, ev: Evento, sufijo: str = "", callar: bool = False, delegado: bool = False,
                      urgente: Optional[bool] = None) -> None:
        if callar:
            return
        cuerpo = f"{ev.cuerpo} — {sufijo}" if sufijo else ev.cuerpo
        try:
            await self.avisar_mr(ev.titulo, cuerpo, ev.ref, self._urgente(ev, delegado) if urgente is None else urgente)
        except Exception as exc:
            log.warning("aviso de MR falló: %s", type(exc).__name__)
