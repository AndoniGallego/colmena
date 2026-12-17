import asyncio
import logging
from collections.abc import AsyncIterator, Sequence
from pathlib import Path

from orquestador.config import Config
from orquestador.rutas import socket_guardian

from .base import (
    Evento,
    Formato,
    Fuente,
    NoDisponible,
    NoExiste,
    Tecla,
    Terminales,
    TerminalesError,
    _CONFIRMAR_PROMPT,
    _LANZAMIENTO_SHELL,
)
from .ids import es_guardian, tipo_de_id
from .modelo import Creado, EstadoSesion, InfoProceso, Lanzamiento, Tablero, TomaPrompt

log = logging.getLogger(__name__)


class Mux:
    nombre = "mux"

    def __init__(self, backends: Sequence[Terminales], nuevas_en: str = "guardian"):
        self.backends = tuple(backends)
        self.nuevas_en = nuevas_en
        caps: set[str] = set()
        for b in self.backends:
            caps.update(b.capacidades)
        self.capacidades = frozenset(caps)
        self._guardian_caido_logeado = False
        self._ultimo_guardian: Tablero | None = None

    def _backend(self, id: str) -> Terminales:
        destino = "guardian" if es_guardian(id) else "herdr"
        for b in self.backends:
            if b.nombre == destino:
                return b
        raise NoDisponible("no hay terminales para ese id")

    def _backend_nombre(self, nombre: str) -> Terminales:
        for b in self.backends:
            if b.nombre == nombre:
                return b
        raise NoDisponible("no hay terminales para ese backend")

    async def tablero(self) -> Tablero:
        tableros: list[Tablero] = []
        caidos: list[str] = []
        for b in self.backends:
            if b.nombre == "guardian":
                try:
                    t = await b.tablero()
                    self._ultimo_guardian = t
                    self._guardian_caido_logeado = False
                    tableros.append(t)
                except (TerminalesError, OSError) as exc:
                    ultimo = getattr(b, "ultimo_tablero", None) or self._ultimo_guardian
                    tableros.append(ultimo or Tablero((), (), (), 0))
                    caidos.append("guardian")
                    if not self._guardian_caido_logeado:
                        log.warning("tablero del guardián no disponible: %s", exc)
                        self._guardian_caido_logeado = True
            else:
                tableros.append(await b.tablero())
        espacios = tuple(e for t in tableros for e in t.espacios)
        lineas = tuple(l for t in tableros for l in t.lineas)
        sesiones = tuple(s for t in tableros for s in t.sesiones)
        revision = sum(t.revision for t in tableros)
        linea_enfocada = next((t.linea_enfocada for t in tableros if t.linea_enfocada is not None), None)
        conflictos = tuple(c for t in tableros for c in t.conflictos)
        return Tablero(espacios, lineas, sesiones, revision, linea_enfocada, conflictos, tuple(caidos))

    async def proceso(self, sesion_id: str) -> InfoProceso:
        return await self._backend(sesion_id).proceso(sesion_id)

    async def leer(
        self,
        sesion_id: str,
        *,
        fuente: Fuente = "visible",
        formato: Formato = "texto",
        lineas: int | None = None,
    ) -> str:
        return await self._backend(sesion_id).leer(
            sesion_id, fuente=fuente, formato=formato, lineas=lineas
        )

    async def abrir_vivo(self, sesion_id: str, *, tamano: tuple[int, int] = (120, 40)):
        if not es_guardian(sesion_id) or tipo_de_id(sesion_id) != "sesion":
            raise NoExiste(sesion_id)
        for b in self.backends:
            if b.nombre == "guardian":
                fn = getattr(b, "abrir_vivo", None)
                if fn is None:
                    raise NoDisponible("el guardián no está configurado")
                return await fn(sesion_id, tamano=tamano)
        raise NoDisponible("el guardián no está configurado")

    async def crear_espacio(self, nombre: str, cwd: str) -> Creado:
        destino = self.nuevas_en
        try:
            return await self._backend_nombre(destino).crear_espacio(nombre, cwd)
        except NoDisponible:
            raise

    async def crear_linea(
        self,
        espacio_id: str,
        nombre: str,
        cwd: str,
        programa: Lanzamiento = _LANZAMIENTO_SHELL,
    ) -> Creado:
        return await self._backend(espacio_id).crear_linea(espacio_id, nombre, cwd, programa)

    async def arrancar_claude(
        self,
        sesion_id: str,
        nombre: str,
        resume: str | None = None,
        *,
        modo: str | None = None,
        dirs_extra: list[str] | None = None,
    ) -> None:
        backend = self._backend(sesion_id)
        if modo is None:
            await backend.arrancar_claude(sesion_id, nombre, resume)
        elif not dirs_extra:
            await backend.arrancar_claude(sesion_id, nombre, resume, modo=modo)
        else:
            await backend.arrancar_claude(sesion_id, nombre, resume, modo=modo, dirs_extra=dirs_extra)

    async def subir_a_auto(self, sesion_id: str) -> None:
        backend = self._backend(sesion_id)
        if "subir_a_auto" not in backend.capacidades:
            raise NoDisponible("pasar a automático no disponible en este backend")
        await backend.subir_a_auto(sesion_id)

    async def cambiar_modo(self, sesion_id: str, modo: str) -> None:
        backend = self._backend(sesion_id)
        if "cambiar_modo" not in backend.capacidades:
            raise NoDisponible("cambiar de nivel no disponible en este backend")
        await backend.cambiar_modo(sesion_id, modo)

    async def renombrar(self, objetivo_id: str, nombre: str) -> None:
        backend = self._backend(objetivo_id)
        if "renombrar" not in backend.capacidades:
            raise NoDisponible("renombrar no disponible en este backend")
        await backend.renombrar(objetivo_id, nombre)

    async def cerrar(self, objetivo_id: str) -> None:
        await self._backend(objetivo_id).cerrar(objetivo_id)

    async def enfocar(self, objetivo_id: str) -> None:
        backend = self._backend(objetivo_id)
        if "foco" not in backend.capacidades:
            return
        await backend.enfocar(objetivo_id)

    async def mandar_prompt(
        self,
        sesion_id: str,
        texto: str,
        *,
        confirmar: frozenset[EstadoSesion] = _CONFIRMAR_PROMPT,
        timeout: float = 30.0,
    ) -> TomaPrompt:
        return await self._backend(sesion_id).mandar_prompt(
            sesion_id, texto, confirmar=confirmar, timeout=timeout
        )

    async def interrumpir(self, sesion_id: str) -> None:
        await self._backend(sesion_id).interrumpir(sesion_id)

    async def esperar(
        self, sesion_id: str, hasta: frozenset[EstadoSesion], timeout: float
    ) -> EstadoSesion:
        return await self._backend(sesion_id).esperar(sesion_id, hasta, timeout)

    async def esperar_listo(self, sesion_id: str, timeout: float) -> str:
        return await self._backend(sesion_id).esperar_listo(sesion_id, timeout)

    async def teclas(self, sesion_id: str, teclas: Sequence[Tecla]) -> None:
        await self._backend(sesion_id).teclas(sesion_id, teclas)

    async def escribir(self, sesion_id: str, texto: str) -> None:
        await self._backend(sesion_id).escribir(sesion_id, texto)

    async def ejecutar(self, sesion_id: str, comando: str) -> None:
        await self._backend(sesion_id).ejecutar(sesion_id, comando)

    def conectar_estados(self, estados) -> None:
        for b in self.backends:
            fn = getattr(b, "conectar_estados", None)
            if fn is not None:
                fn(estados)

    def suscribir(self) -> AsyncIterator[Evento]:
        subs = []
        for b in self.backends:
            sub = b.suscribir()
            if b.nombre == "guardian":
                sub = _SuscripcionGuardianMux(sub)
            subs.append(sub)
        return _SuscripcionMux(subs)


class _SuscripcionMux:
    def __init__(self, subs: list[AsyncIterator[Evento]]) -> None:
        self._subs = subs
        self._cola: asyncio.Queue[Evento | None] = asyncio.Queue()
        self._cerrada = False
        self._error: Exception | None = None
        self._tareas = [asyncio.create_task(self._bomba(s)) for s in subs]
        self._cierres_hijos: set[asyncio.Task] = set()

    def _cancelar_bombas(self) -> None:
        for t in self._tareas:
            if not t.done():
                t.cancel()

    def _programar_cierre_hijos(self) -> None:
        for sub in self._subs:
            aclose = getattr(sub, "aclose", None)
            if aclose is None:
                continue

            async def _cerrar(aclose=aclose) -> None:
                try:
                    await aclose()
                except Exception:
                    log.exception("error al cerrar suscripción hijo del mux")

            t = asyncio.ensure_future(_cerrar())
            self._cierres_hijos.add(t)
            t.add_done_callback(self._cierres_hijos.discard)

    def _liberar(self) -> None:
        if self._cerrada:
            return
        self._cerrada = True
        self._cancelar_bombas()
        self._programar_cierre_hijos()

    async def _bomba(self, sub: AsyncIterator[Evento]) -> None:
        try:
            async for ev in sub:
                if self._cerrada:
                    break
                await self._cola.put(ev)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.exception("error en suscripción de backend del mux")
            if self._error is None:
                self._error = exc
            await self._cola.put(None)
        else:
            await self._cola.put(None)

    def __aiter__(self) -> AsyncIterator[Evento]:
        return self

    async def __anext__(self) -> Evento:
        if self._cerrada:
            if self._error is not None:
                exc = self._error
                self._error = None
                raise exc
            raise StopAsyncIteration
        try:
            while True:
                item = await self._cola.get()
                if self._error is not None:
                    exc = self._error
                    self._error = None
                    self._liberar()
                    await asyncio.gather(*self._tareas, return_exceptions=True)
                    if self._cierres_hijos:
                        await asyncio.gather(*self._cierres_hijos, return_exceptions=True)
                    raise exc
                if item is not None:
                    return item
                if self._cerrada:
                    raise StopAsyncIteration
                if all(t.done() for t in self._tareas):
                    raise StopAsyncIteration
        except asyncio.CancelledError:
            self._liberar()
            raise

    async def aclose(self) -> None:
        if self._cerrada:
            return
        self._cerrada = True
        self._cancelar_bombas()
        err: BaseException | None = None
        try:
            for sub in self._subs:
                aclose = getattr(sub, "aclose", None)
                if aclose is not None:
                    await aclose()
        except BaseException as exc:
            log.debug("aclose: falló (se sigue)", exc_info=True)
            err = exc
        finally:
            await asyncio.gather(*self._tareas, return_exceptions=True)
            while not self._cola.empty():
                self._cola.get_nowait()
            try:
                self._cola.put_nowait(None)
            except asyncio.QueueFull:
                pass
        if err is not None:
            raise err


class _SuscripcionGuardianMux:
    def __init__(self, hijo: AsyncIterator[Evento]) -> None:
        self._hijo = hijo

    def __aiter__(self) -> AsyncIterator[Evento]:
        self._hijo = self._hijo.__aiter__()
        return self

    async def __anext__(self) -> Evento:
        ev = await self._hijo.__anext__()
        if ev.tipo in ("caido", "volvio") and ev.backend == "guardian":
            return Evento("tablero", "guardian", datos={"motivo": "seguridad"})
        return ev

    async def aclose(self) -> None:
        aclose = getattr(self._hijo, "aclose", None)
        if aclose is not None:
            await aclose()


def crear_terminales(cfg: Config, *, guardian=None) -> Mux:
    """Las terminales son las del guardián: el socket sale de `guardian.socket` o de `XDG_RUNTIME_DIR`."""
    backends: list[Terminales] = []
    if guardian is not None:
        backends.append(guardian)
    else:
        from .guardian import ClienteGuardian

        gcfg = cfg.guardian if isinstance(cfg.guardian, dict) else {}
        ruta_raw = gcfg.get("socket")
        ruta = Path(str(ruta_raw)) if ruta_raw else socket_guardian()
        if ruta is not None:
            backends.append(ClienteGuardian(ruta))
        else:
            log.error("sin socket del guardián (XDG_RUNTIME_DIR o guardian.socket): no hay terminales")
    return Mux(backends, nuevas_en="guardian")
