"""Ciclo de vida de la app: qué arranca y qué se cierra con ella (tareas de fondo, canales y guardado al apagar).

Los manejadores se registran en el orden de siempre: Starlette los corre en ese orden al arrancar y al cerrar.
"""
import asyncio
import inspect
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import FastAPI

from .agenda import parse_hora
from .ayudantes_cierre import cerrar_espacios_vacios_de_ayudantes
from .composicion import Servicios, panes_en_carpeta
from .enchufe import TerminalesError
from .heap import devolver_periodicamente
from .mcp_canal import ServidorMcp
from .recarga import ServidorRecarga
from .uso_claude import RESCAN_THROTTLE

log = logging.getLogger(__name__)


def _fondo_habilitado() -> bool:
    return not os.environ.get("ORQ_NO_AUTOINDEX")


def registrar_ciclo_de_vida(app: FastAPI, s: Servicios, *, ganchos_socket: Optional[Path],
                            mcp_socket: Optional[Path], recarga_socket: Optional[Path],
                            nudo_socket: Optional[Path], navegador_socket: Optional[Path] = None) -> None:
    _despertadores(app, s)
    _arranque_general(app, s)
    _apagado_general(app, s)
    _canal_ganchos(app, s, ganchos_socket)
    _canal_mcp(app, s, mcp_socket)
    _canal_recarga(app, s, recarga_socket)
    _canal_nudo(app, s, nudo_socket)
    _canal_navegador(app, s, navegador_socket)
    _cursor_y_telemetria(app, s)
    _programadas(app, s)
    _vigilante_back(app, s)
    s.inicio_piezas.append(_iniciar_resumen(s))


def _despertadores(app: FastAPI, s: Servicios) -> None:
    async def despertadores_startup():
        if _fondo_habilitado():
            s.spawn(s.despertadores.bucle())

    app.router.on_startup.append(despertadores_startup)


def _arranque_general(app: FastAPI, s: Servicios) -> None:
    cfg, hub, push, spawn = s.cfg, s.hub, s.push, s.spawn

    async def escanear_uso_periodicamente() -> None:
        while True:
            try:
                await asyncio.to_thread(s.uso_claude.scan)
            except Exception:
                log.exception("no pude escanear el uso de Claude")
            await asyncio.sleep(RESCAN_THROTTLE)

    async def cerrar_guias_huerfanas() -> None:
        """Al arrancar: cierra los ayudantes de guía que quedaron de la corrida anterior (nadie los usa)."""
        try:
            snap = await s.terminales.snapshot(fresh=True)
        except (TerminalesError, OSError, ValueError):
            log.warning("guía: no pude ver las terminales para cerrar ayudantes huérfanos")
            return
        for pane in panes_en_carpeta(snap, s.carpeta_guia):
            if pane == s.guia.snapshot()["pane"]:
                continue
            try:
                await s.puente_guia.cerrar_pane(pane)
            except Exception:
                log.exception("guía: no pude cerrar el ayudante huérfano %s", pane)
        try:
            await cerrar_espacios_vacios_de_ayudantes(s.terminales, s.cierres)
        except Exception:
            log.exception("ayudantes: no pude limpiar los espacios vacíos")

    async def push_startup():
        hub.set_keep_alive(push.active)
        for fn in list(s.inicio_piezas):
            try:
                resultado = fn()
                if inspect.isawaitable(resultado):
                    await resultado
            except Exception:
                log.exception("una pieza falló al iniciar")
        if parse_hora(cfg.cierre_hora) and _fondo_habilitado():
            spawn(s.cierre_aviso.run())
        if _fondo_habilitado():
            spawn(s.vigia_entornos.run())
            spawn(s.vigia_trabas.run())
        s.loop_ref[:] = [asyncio.get_running_loop()]
        try:
            s.telemetria.borrar_viejos()
        except Exception:
            log.exception("no pude borrar la telemetría vieja")
        try:
            s.reunion.recuperar()
        except Exception:
            log.exception("no pude recuperar las reuniones del diario")
        try:
            s.puente_reu.borrar_capturas()
        except OSError:
            log.exception("no pude borrar las capturas viejas del Copiloto")
        try:
            s.puente_guia.borrar_capturas()
        except OSError:
            log.exception("no pude borrar las capturas viejas de la guía")
        try:
            s.puente_guia.borrar_transcripts()
        except OSError:
            log.exception("no pude borrar los transcripts viejos de la guía")
        s.lanzar_reunion(cerrar_guias_huerfanas())
        if _fondo_habilitado():
            spawn(asyncio.to_thread(s.library.index_all))
            spawn(asyncio.to_thread(s.library.run_capturas_backfill))
            spawn(escanear_uso_periodicamente())
            s.memoria.fondo()
            spawn(devolver_periodicamente())
            if s.mrs.habilitado and s.mrs.disponible():
                spawn(s.mrs.run())

    app.router.on_startup.append(push_startup)


def _apagado_general(app: FastAPI, s: Servicios) -> None:
    async def piezas_shutdown():
        for fn in list(s.cierre_piezas):
            try:
                resultado = fn()
                if inspect.isawaitable(resultado):
                    await resultado
            except Exception:
                log.exception("una pieza falló al cerrar")

    app.router.on_shutdown.append(piezas_shutdown)

    def state_shutdown() -> None:
        for nombre, flush in (("estado", s.state.flush), ("biblioteca", s.library.flush), ("notas", s.notas.flush)):
            try:
                flush()
            except Exception:
                log.exception("no pude guardar %s al apagar", nombre)

    app.router.on_shutdown.append(state_shutdown)


def _canal_ganchos(app: FastAPI, s: Servicios, ganchos_socket: Optional[Path]) -> None:
    if ganchos_socket is None:
        app.state.ganchos = None

        async def permisos_shutdown():
            await s.permisos.cerrar_todo()

        app.router.on_shutdown.append(permisos_shutdown)
        return

    from .ganchos.canal import ServidorGanchos

    ganchos_srv = ServidorGanchos(s.enrutador.manejar)
    app.state.ganchos = ganchos_srv

    async def ganchos_startup():
        try:
            await ganchos_srv.abrir(ganchos_socket)
        except (PermissionError, OSError) as exc:
            log.error("no se pudo abrir el canal de ganchos: %s", exc)

    async def ganchos_shutdown():
        tareas = list(s.permisos_observer_tasks)
        for t in tareas:
            t.cancel()
        if tareas:
            try:
                await asyncio.wait_for(
                    asyncio.gather(*tareas, return_exceptions=True),
                    2.0,
                )
            except asyncio.TimeoutError:
                pass
        await s.permisos.cerrar_todo()
        await ganchos_srv.cerrar()

    app.router.on_startup.append(ganchos_startup)
    app.router.on_shutdown.append(ganchos_shutdown)


def _canal_mcp(app: FastAPI, s: Servicios, mcp_socket: Optional[Path]) -> None:
    if mcp_socket is None:
        app.state.mcp = None
        return
    mcp_srv = ServidorMcp(s.tablero_mcp, app.state.mcp_ops)
    app.state.mcp = mcp_srv

    async def mcp_startup():
        try:
            await mcp_srv.abrir(mcp_socket)
        except (PermissionError, OSError) as exc:
            log.error("no se pudo abrir el canal del MCP: %s", exc)

    async def mcp_shutdown():
        await mcp_srv.cerrar()

    app.router.on_startup.append(mcp_startup)
    app.router.on_shutdown.append(mcp_shutdown)


def _canal_recarga(app: FastAPI, s: Servicios, recarga_socket: Optional[Path]) -> None:
    if recarga_socket is None:
        app.state.recarga_socket = None
        return
    recarga_srv = ServidorRecarga(s.recarga.pedir)
    app.state.recarga_socket = recarga_srv

    async def recarga_startup():
        try:
            await recarga_srv.abrir(recarga_socket)
        except (PermissionError, OSError) as exc:
            log.error("no se pudo abrir el socket de recarga: %s", exc)

    async def recarga_shutdown():
        try:
            await asyncio.wait_for(s.recarga.esperar_envios(), 5)
        except asyncio.TimeoutError:
            log.warning("timeout esperando envíos de recarga en curso")
        await recarga_srv.cerrar()

    app.router.on_startup.append(recarga_startup)
    app.router.on_shutdown.append(recarga_shutdown)


def _canal_navegador(app: FastAPI, s: Servicios, navegador_socket: Optional[Path]) -> None:
    """Socket de `orquestador navegador`: mismo servidor de líneas JSON que el nudo, otro manejador."""
    if navegador_socket is None:
        return
    from .navegador_pc import crear_manejador
    from .nudo import ServidorNudo

    srv = ServidorNudo(crear_manejador(s.navegador_pc, lambda: s.hub.board))

    async def navegador_startup():
        try:
            await srv.abrir(navegador_socket)
        except (PermissionError, OSError) as exc:
            log.error("no se pudo abrir el socket del navegador: %s", exc)

    app.router.on_startup.append(navegador_startup)
    app.router.on_shutdown.append(srv.cerrar)


def _canal_nudo(app: FastAPI, s: Servicios, nudo_socket: Optional[Path]) -> None:
    if nudo_socket is None:
        app.state.nudo_socket = None
        return
    from .nudo import ServidorNudo, crear_manejador

    nudo_srv = ServidorNudo(crear_manejador(s.nudo, lambda: s.hub.board))
    app.state.nudo_socket = nudo_srv

    async def nudo_startup():
        try:
            await nudo_srv.abrir(nudo_socket)
        except (PermissionError, OSError) as exc:
            log.error("no se pudo abrir el socket del nudo: %s", exc)

    app.router.on_startup.append(nudo_startup)
    app.router.on_shutdown.append(nudo_srv.cerrar)


def _cursor_y_telemetria(app: FastAPI, s: Servicios) -> None:
    app.router.on_startup.append(s.cursor_runner.al_arrancar)   # marca interrumpidos
    app.router.on_shutdown.append(s.cursor_runner.cerrar)

    def telemetria_shutdown() -> None:
        try:
            s.pedidos_pestana.cortar()
        except Exception:
            log.exception("no pude cortar los pedidos al apagar")
        if s.telemetria_handler is not None:
            try:
                s.telemetria_handler.flush()
            except Exception:
                log.exception("no pude volcar la telemetría al apagar")

    app.router.on_shutdown.append(telemetria_shutdown)


def _programadas(app: FastAPI, s: Servicios) -> None:
    async def programadas_startup():
        if _fondo_habilitado():
            s.spawn(s.programadas.bucle())

    app.router.on_startup.append(programadas_startup)


def _vigilante_back(app: FastAPI, s: Servicios) -> None:
    vigilante_tarea: list = []

    async def vigilante_back_startup():
        vigilante_tarea.append(asyncio.create_task(s.vigilante_back.bucle()))

    async def vigilante_back_shutdown():
        # Solo las de este bucle: si la app arrancó dos veces en el mismo proceso, la otra la cierra su bucle.
        loop = asyncio.get_running_loop()
        propias = [t for t in vigilante_tarea if t.get_loop() is loop]
        for t in propias:
            t.cancel()
        await asyncio.gather(*propias, return_exceptions=True)
        for t in propias:
            vigilante_tarea.remove(t)

    app.router.on_startup.append(vigilante_back_startup)
    app.router.on_shutdown.append(vigilante_back_shutdown)


def _iniciar_resumen(s: Servicios):
    """Corre con las piezas al arrancar (va primero en su lista, antes que las piezas montadas)."""
    def iniciar_resumen() -> None:
        try:
            s.library.quitar_resumenes_viejos(datetime.now(timezone.utc))
        except Exception:
            log.exception("no pude quitar los resúmenes viejos de la Biblioteca")
        if parse_hora(s.cfg.telemetria_resumen_hora) and _fondo_habilitado():
            s.spawn(s.resumen_semanal.run())

    return iniciar_resumen
