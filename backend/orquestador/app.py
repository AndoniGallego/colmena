"""Punto de entrada del back: `create_app` arma la app de Colmena.

Qué hace cada parte: `composicion` arma los servicios, `middlewares` el tope de cuerpo y las cabeceras,
`ciclo_vida` lo que arranca y se cierra con la app y `montaje` los routers de cada dominio.
"""
import asyncio
from pathlib import Path
from typing import Optional

from fastapi import FastAPI

from . import voz as voz_mod
from .biblioteca import Library
from .board import BoardHub
from .ciclo_vida import registrar_ciclo_de_vida
from .composicion import armar_servicios, publicar_estado
from .config import HANDOFFS_DIR, UPLOADS_DIR, Config
from .digest import DigestService
from .memoria import MemoriaService
from .middlewares import montar_middlewares
from .montaje import montar_rutas
from .mrs import MrsService
from .mrs_api import Redactor
from .push import PushService
from .state import StateStore
from .telemetria import Telemetria


def create_app(cfg: Config, secret: bytes, state: StateStore, hub: Optional[BoardHub] = None,
               digests: Optional[DigestService] = None,
               dist: Optional[Path] = None, handoffs_dir: Path = HANDOFFS_DIR,
               uploads_dir: Path = UPLOADS_DIR, push: Optional[PushService] = None,
               env_pane_id: Optional[str] = None, dialog_sleep=asyncio.sleep,
               library: Optional[Library] = None, voz: Optional[voz_mod.VozService] = None,
               memoria: Optional[MemoriaService] = None,
               mrs: Optional[MrsService] = None, redactor: Optional[Redactor] = None,
               entrada_interna: bool = True, enchufe=None,
               ganchos_socket: Optional[Path] = None,
               recarga_socket: Optional[Path] = None, nudo_socket: Optional[Path] = None, entornos_runner=None,
               mcp_socket: Optional[Path] = None, navegador_socket: Optional[Path] = None,
               kit_opts: Optional[dict] = None, piezas: Optional[list] = None,
               piezas_opts: Optional[dict] = None, piezas_paquete: str = "orquestador.piezas",
               reunion_opts: Optional[dict] = None,
               telemetria: Optional[Telemetria] = None, telemetria_handler=None,
               registro_dir: Optional[Path] = None, video=None) -> FastAPI:
    """Crea la app: arma los servicios, los publica en app.state, monta middlewares, ciclo de vida y rutas."""
    app = FastAPI(title="Colmena", docs_url=None, redoc_url=None, openapi_url=None)
    s = armar_servicios(cfg, secret, state, app_state=app.state, hub=hub, digests=digests, handoffs_dir=handoffs_dir,
                        uploads_dir=uploads_dir, push=push, env_pane_id=env_pane_id, dialog_sleep=dialog_sleep,
                        library=library, voz=voz, memoria=memoria, mrs=mrs, redactor=redactor, enchufe=enchufe,
                        reunion_opts=reunion_opts, telemetria=telemetria, telemetria_handler=telemetria_handler,
                        registro_dir=registro_dir, video=video)
    publicar_estado(app.state, s)
    montar_middlewares(app, cfg, entrada_interna)
    # Antes que las rutas: el resumen semanal tiene que quedar antes que los arranques de las piezas.
    registrar_ciclo_de_vida(app, s, ganchos_socket=ganchos_socket, mcp_socket=mcp_socket,
                            recarga_socket=recarga_socket, nudo_socket=nudo_socket,
                            navegador_socket=navegador_socket)
    montar_rutas(app, s, dist=dist, entornos_runner=entornos_runner, kit_opts=kit_opts, piezas=piezas,
                 piezas_opts=piezas_opts, piezas_paquete=piezas_paquete)
    return app
