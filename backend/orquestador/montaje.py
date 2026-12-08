"""Montaje de rutas: arma los routers de cada dominio con sus servicios y los cuelga de la app.

El orden de inclusión es el de siempre: FastAPI prueba las rutas en ese orden, así que no se reordena.
"""
import os
import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, FastAPI

from . import auth
from . import piezas as piezas_mod
from .actualizacion import build_router as actualizacion_router
from .adjuntos_api import build_router as adjuntos_router
from .archivos_api import build_router as archivos_router
from .auth_api import build_routers as auth_routers
from .avisos_api import build_router as avisos_router
from .biblioteca_api import build_router as biblioteca_router
from .cambios_escritura import build_router as commitear_router
from .cierre_api import build_router as cierre_router
from .comentarios_diff import build_router as comentarios_router
from .composicion import Servicios
from .config import REPO_ROOT, verify_pin
from .consumo import build_router as consumo_router
from .cursor_api import build_router as cursor_router
from .ias_api import build_router as ias_router
from .despertadores_api import build_router as despertadores_router
from .engram_orden_api import build_router as engram_orden_router
from .entornos import build_router as entornos_router
from .eventos_api import build_router as eventos_router
from .guia_api import build_router as guia_router
from .kit_vista import build_router as kit_router
from .limpieza_api import build_router as limpieza_router
from .memoria_api import build_router as memoria_router
from .modo_auto_api import build_router as modo_auto_router
from .mrs_api import build_router as mrs_router
from .notas_api import build_router as notas_router
from .pedidos_api import build_router as pedidos_router
from .permisos_api import build_router as permisos_router
from .programadas_api import build_router as programadas_router
from .registro_app import build_router as registro_app_router
from .reunion_api import build_router as reunion_router
from .sesiones_api import build_router as sesiones_router
from .spa_api import build_router as spa_router
from .tablero_api import build_router as tablero_router
from .telemetria_api import build_router as telemetria_router
from .terminales_api import build_router as terminales_router, tctx
from .transcripts_api import build_router as transcripts_router
from .uso_api import build_router as uso_router
from .vivo_api import build_router as vivo_router
from .atajos_pc_api import build_router as atajos_pc_router
from .navegador_pc_api import build_router as navegador_pc_router

KEEPALIVE = 15.0
BUILD_ID = re.compile(r"const VERSION = '([A-Za-z0-9]{1,32})'")


def build_id(dist: Path, cache: dict) -> str:
    """Id del build que el front ya instalado compara con el suyo; el que sella vite en sw.js."""
    sw = dist / "sw.js"
    try:
        mtime = sw.stat().st_mtime_ns
        if cache.get("mtime") != mtime:
            found = BUILD_ID.search(sw.read_text(encoding="utf-8"))
            cache.update(mtime=mtime, id=found.group(1) if found else "")
    except OSError:
        return ""
    return cache.get("id", "")


def frontend_dir() -> Path:
    env = os.environ.get("ORQ_FRONTEND_DIR")
    return Path(env) if env else REPO_ROOT / "frontend" / "dist"


def montar_rutas(app: FastAPI, s: Servicios, *, dist: Optional[Path], entornos_runner, kit_opts: Optional[dict],
                 piezas: Optional[list], piezas_opts: Optional[dict], piezas_paquete: str) -> None:
    """`public` no pide sesión; `api` sí. El visor en vivo va antes que las dos y la SPA al final (atrapa todo)."""
    dist = dist if dist is not None else frontend_dir()
    public = APIRouter(prefix="/api")
    api = APIRouter(prefix="/api", dependencies=[Depends(auth.require_session)])
    public.include_router(actualizacion_router(s.data_directory / "actualizaciones", lambda: s.cfg.app_origin))
    _sesiones_y_tablero(api, s, app)
    _reunion_guia_y_eventos(api, s, dist)
    api.include_router(despertadores_router(s.despertadores, lambda p: (s.agente_del_board(p) or (None,))[0]))
    _acceso_pedidos_y_terminales(public, api, s)
    _memoria_biblioteca_y_avisos(api, s)
    _cambios_y_commits(api, s)
    _cursor_programadas_y_telemetria(api, s)
    api.include_router(mrs_router(s.mrs, s.redactor, s.limiter, verify_pin, s.cfg.pin))
    api.include_router(entornos_router(s.cfg, entornos_runner))
    api.include_router(kit_router(**(kit_opts or {})))
    _piezas(api, s, piezas, piezas_opts, piezas_paquete)
    api.include_router(navegador_pc_router(s.navegador_pc))
    api.include_router(atajos_pc_router(s.atajos_pc))

    app.include_router(vivo_router(abrir_vivo=s.abrir_vivo, app_state=app.state, cupos_vivo=s.cupos_vivo,
                                   enchufe=s.enchufe, escritura=s.escritura, secret=s.secret, tacciones=s.tacciones,
                                   vivo_habilitado=s.vivo_habilitado))
    app.include_router(public)
    app.include_router(api)
    app.include_router(spa_router(dist=dist))


def _sesiones_y_tablero(api: APIRouter, s: Servicios, app: FastAPI) -> None:
    hub = s.hub
    api.include_router(tablero_router(hub=hub, state=s.state, emit_all=s.emit_all, app_state=app.state))
    api.include_router(sesiones_router(digests=s.digests, enchufe=s.enchufe, handoffs_dir=s.handoffs_dir, hub=hub,
                                       mensajes=s.mensajes, pregunta_sesion=s.pregunta_sesion, traspasos=s.traspasos))
    api.include_router(modo_auto_router(dialogos=s.dialogos, hub=hub, enchufe=s.enchufe))
    api.include_router(cierre_router(cierres=s.cierres, guardado=s.guardado, mudanzas=s.mudanzas, sombra=s.sombra))
    api.include_router(limpieza_router(cierres=s.cierres, guardado=s.guardado, hub=hub, limpieza=s.limpieza,
                                       copias_huerfanas=lambda abiertos: s.tacciones.copias_huerfanas(abiertos)))
    api.include_router(permisos_router(dialogos=s.dialogos, hub=hub, permisos=s.permisos, state=s.state, cfg=s.cfg,
                                       emit_all=s.emit_all))


def _reunion_guia_y_eventos(api: APIRouter, s: Servicios, dist: Path) -> None:
    api.include_router(reunion_router(reunion=s.reunion, guia=s.guia, repos_reunion=s.repos_reunion,
                                      ctx_reunion=s.ctx_reunion, tctx=tctx, lanzar_reunion=s.lanzar_reunion))
    api.include_router(guia_router(s.guia))
    api.include_router(eventos_router(build_cache={}, build_id=build_id, cfg=s.cfg, dist=dist, guia=s.guia,
                                      hub=s.hub, keepalive=lambda: KEEPALIVE, atajos_pc=s.atajos_pc, navegador_pc=s.navegador_pc, nudo=s.nudo, push=s.push,
                                      reunion=s.reunion))


def _acceso_pedidos_y_terminales(public: APIRouter, api: APIRouter, s: Servicios) -> None:
    rutas_publicas, rutas_sesion = auth_routers(cfg=s.cfg, data_directory=s.data_directory, epoch=s.epoch_ref,
                                                limiter=s.limiter, secret=s.secret, tacciones=s.tacciones)
    public.include_router(rutas_publicas)
    api.include_router(rutas_sesion)
    api.include_router(pedidos_router(cierres=s.cierres, despertadores=s.despertadores, guardado=s.guardado,
                                      mensajes=s.mensajes, origenes_pedidos=s.origenes_pedidos, pedidos_pestana=s.pedidos_pestana,
                                      resueltos=s.pedidos_resueltos,
                                      pegar_mensajes_nuevos=s.pegar_mensajes_nuevos, push=s.push,
                                      tacciones=s.tacciones, tnotify=s.tnotify))
    api.include_router(terminales_router(comando_sesion=s.comando_sesion, escritura=s.escritura,
                                         pegar_mensajes_nuevos=s.pegar_mensajes_nuevos, tacciones=s.tacciones,
                                         terminales=s.terminales, vivo_habilitado=s.vivo_habilitado))
    api.include_router(transcripts_router(hub=s.hub, subagentes=s.subagentes, transcripts=s.transcripts))
    api.include_router(adjuntos_router(s.uploads_dir, s.voz, s.video))
    api.include_router(archivos_router(s.archivos_sesion, s.comandos_sesion))
    api.include_router(uso_router(hub=s.hub, uso_claude=s.uso_claude))


def _memoria_biblioteca_y_avisos(api: APIRouter, s: Servicios) -> None:
    api.include_router(memoria_router(s.memoria))
    api.include_router(engram_orden_router(s.orden_memorias))
    api.include_router(biblioteca_router(s.library))
    api.include_router(avisos_router(push=s.push, hub=s.hub, mrs=s.mrs, nudo=s.nudo,
                                     enviar_cierre_dia=s.enviar_cierre_dia))


def _cambios_y_commits(api: APIRouter, s: Servicios) -> None:
    api.include_router(comentarios_router(hub=s.hub, cambios_svc=s.cambios_svc, mensajes=s.mensajes, cfg=s.cfg,
                                          state=s.state))
    api.include_router(commitear_router(hub=s.hub, cfg=s.cfg, indice_svc=s.indice_svc, propuestas=s.propuestas_commit,
                                        mensajes=s.mensajes))


def _cursor_programadas_y_telemetria(api: APIRouter, s: Servicios) -> None:
    api.include_router(cursor_router(s.cursor_runner))
    api.include_router(ias_router(s.ias))
    api.include_router(programadas_router(s.programadas, s.limiter, verify_pin, s.cfg.pin))
    api.include_router(notas_router(s.notas, s.emit_all))
    api.include_router(consumo_router(s.telemetria, s.medidor_back, vigilante=s.vigilante_back))
    api.include_router(registro_app_router(s.registro_app, s.telemetria))
    api.include_router(telemetria_router(s.telemetria, propuestas=s.propuestas,
                                         metrica_actual=s.metrica_actual_propuesta))


def _piezas(api: APIRouter, s: Servicios, piezas: Optional[list], piezas_opts: Optional[dict],
            piezas_paquete: str) -> None:
    def contexto_pieza(nombre: str) -> piezas_mod.ContextoPieza:
        return piezas_mod.ContextoPieza(api=api, cfg=s.cfg, data_directory=s.data_directory, push=s.push,
                                        spawn=s.spawn, opciones=(piezas_opts or {}).get(nombre, {}),
                                        inicio=s.inicio_piezas, cierre=s.cierre_piezas)

    if piezas is None or piezas:
        piezas_mod.montar_todas(piezas_mod.descubrir(piezas_paquete), contexto_pieza, piezas)
