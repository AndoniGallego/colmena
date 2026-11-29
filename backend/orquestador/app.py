import asyncio
import inspect
import json
import logging
import os
import re
import shutil
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Callable, Optional

from fastapi import APIRouter, Depends, FastAPI
from fastapi.responses import JSONResponse
from starlette.middleware.gzip import GZipMiddleware

from . import auth
from .actualizacion import build_router as actualizacion_router
from .adjuntos_api import build_router as adjuntos_router
from .avisos_api import build_router as avisos_router
from .guia_api import build_router as guia_router
from .reunion_api import build_router as reunion_router
from .biblioteca import Library
from .biblioteca_api import build_router as biblioteca_router
from .memoria_api import build_router as memoria_router
from .board import BoardHub
from .fondo import FondoService
from .cierre import CierreBody, CierreService, PreviewBody
from .ir_a_pc import IrAPc
from .limpieza import LimpiezaService
from .memoria import MemoriaService
from .config import HANDOFFS_DIR, REPO_ROOT, UPLOADS_DIR, Config, load_epoch, verify_pin
from .dialogos import PUSH_TEXTS, DialogService
from .hook_andokit import DetectorHookAndokit
from .estado_sesiones import EstadoSesiones, agentes_del_tablero
from .ganchos import ajustes as ganchos_ajustes
from .ganchos.enrutador import Enrutador
from .permisos import AuditoriaPermisos, PermisosService
from .digest import DigestService
from .hardening import HardeningMiddleware, build_csp
from .heap import devolver_periodicamente
from .locks import PaneLocks
from . import envio_sesion
from .mensaje import MAX_TEXT, MensajeBody, MensajeService
from .pregunta_sesion import PreguntaSesionService
from .comando_sesion import ComandoSesionService
from .mrs import GitlabError, MrsService
from .cambios import CambiosService
from .mrs_api import Redactor, build_router as mrs_router
from .entornos import build_router as entornos_router, docker_bin as entornos_docker_bin
from .entornos_vigia import VigiaEntornos
from .trabas import Umbrales as UmbralesTrabas
from .trabas_vigia import VigiaTrabas
from .kit_vista import build_router as kit_router
from . import piezas as piezas_mod
from .replies import ReplyTracker
from .tablero_api import build_router as tablero_router
from .auth_api import build_routers as auth_routers
from .spa_api import build_router as spa_router
from .vivo_api import build_router as vivo_router
from .pedidos_api import build_router as pedidos_router
from .terminales_api import build_router as terminales_router, tctx
from .permisos_api import build_router as permisos_router
from .eventos_api import build_router as eventos_router
from .transcripts_api import build_router as transcripts_router
from .uso_api import build_router as uso_router
from .sesiones_api import build_router as sesiones_router
from .cierre_api import build_router as cierre_router
from .limpieza_api import build_router as limpieza_router
from .agenda import parse_hora
from .cierre_dia import CierreDiaAviso, contenido_cierre_dia, frase_resumen_cierre, ramas_sin_integrar
from .colmena_pestana import pedido_desde_comando_bash
from .nueva_tarea import Worktrees
from .preparar_copia import ConfianzaPreparar
from .nueva_terminal import validar_carpeta
from .pedidos_pestana import PedidosPestanaStore
from .mcp_canal import ServidorMcp
from .mcp_ops import OpsAcciones, OpsCommit, OpsLectura, buscador_memoria_trabajo
from .pedidos_sesion import PedidosSesion
from .avisos_origen import AvisosOrigen
from .push import PushService, agentes_por_pane
from .state import StateStore
from .telemetria import Telemetria
from .telemetria_respuesta import SeguidorRespuestas
from .telemetria_cierres import SeguidorCierres
from .telemetria_eventos import campos_pedido
from .sombra import Sombra
from .internas import predicado_de_carpetas
from .terminales import Terminales, merged_panes
from . import terminales_acciones as tacc
from .sesiones_viejas import SesionesViejas
from .uso_claude import project_key
from .subagentes import SubagentService
from .tareas import vigilar
from .transcript import TranscriptService
from .enchufe import NoDisponible, TerminalesError, crear_terminales, sesion_propia
from . import terminal_vivo
from .engram import ESCRITURA, EngramCliente, argv_docker_guardar
from .guardian.lanzador import CARPETA_COPILOTO, CARPETA_GUIA, _CONTENEDOR_RE, ConfigInvalida, ajustes_de, rutas_protegidas
from .copiloto import PuenteCopiloto, relacionada
from . import mostrar as mostrar_mod
from .guia import GuiaStore
from .guia_puente import PuenteGuia
from .reunion import ReunionStore, ajustes_reunion
from .reunion_detector import Detector
from .traspaso import TraspasoService
from .dominio import TraspasoError
from .guardado import GuardadoService
from .mudanza import MudanzaService, MudanzaStore, pid_vivo_proc, remapear_en
from .uso import UsoStore
from .uso_claude import RESCAN_THROTTLE, ClaudeUso, nombres_herdr, project_key
from .statusline import ctx_dir
from . import silencio
from . import uploads as uploads_mod
from . import voz as voz_mod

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
MAX_BODY = 64 * 1024
PERMISSIONS_POLICY = b"microphone=(self), camera=(), geolocation=(), usb=(), payment=(), display-capture=()"
log = logging.getLogger(__name__)
_MEMORIA_TRABAJO_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")


def guardador_memoria_trabajo(cfg) -> Optional[Callable[[str, str], None]]:
    raw = cfg.guardian if isinstance(cfg.guardian, dict) else {}
    contenedor, proyecto = raw.get("memoria_contenedor"), raw.get("memoria_trabajo")
    docker = cfg.docker_bin or shutil.which("docker") or ""
    if not (isinstance(contenedor, str) and isinstance(proyecto, str) and docker
            and _CONTENEDOR_RE.fullmatch(contenedor) and _MEMORIA_TRABAJO_RE.fullmatch(proyecto)):
        return None

    def guardar(titulo: str, contenido: str) -> None:
        cliente = EngramCliente(argv_docker_guardar(docker, contenedor, proyecto), permitidas=ESCRITURA)
        try:
            cliente.llamar("mem_save", {"title": titulo, "type": "discovery", "content": contenido, "project": proyecto})
        finally:
            cliente.cerrar()

    return guardar


RUTAS_CAPTURA = frozenset({"/api/reunion/mostrar", "/api/guia/pedir", "/api/guia/siguiente"})


REPOS_REUNION_MAX = 60
DEV_ESCANEO_MAX = 200


class SecurityMiddleware:
    def __init__(self, app, csp: str):
        self.app = app
        self.csp = csp.encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        length = headers.get(b"content-length", b"0")
        chunked = b"chunked" in headers.get(b"transfer-encoding", b"")
        if scope["method"] == "POST" and scope["path"] == "/api/uploads":
            too_big = not length.isdigit() or int(length) > uploads_mod.MAX_UPLOAD + uploads_mod.MAX_BODY_OVERHEAD
        elif scope["method"] == "POST" and scope["path"] in RUTAS_CAPTURA:
            too_big = not length.isdigit() or int(length) > mostrar_mod.CUERPO_MAX or chunked
        elif scope["method"] == "POST" and scope["path"] == "/api/voz/transcribir":
            too_big = not length.isdigit() or int(length) > voz_mod.MAX_AUDIO + voz_mod.MAX_BODY_OVERHEAD
        else:
            too_big = not length.isdigit() or int(length) > MAX_BODY or chunked
        is_api = scope["path"].startswith("/api/")

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                extra = [(b"content-security-policy", self.csp), (b"x-content-type-options", b"nosniff"),
                         (b"referrer-policy", b"no-referrer"), (b"permissions-policy", PERMISSIONS_POLICY)]
                existentes = {k.lower() for k, _ in message["headers"]}
                if is_api and b"cache-control" not in existentes:
                    extra.append((b"cache-control", b"no-store"))
                nuevas = [(k, v) for k, v in extra if k.lower() not in existentes]
                message = {**message, "headers": list(message["headers"]) + nuevas}
            await send(message)

        if too_big:
            await JSONResponse({"detail": "cuerpo demasiado grande"}, status_code=413)(scope, receive,
                                                                                    send_with_headers)
            return
        await self.app(scope, receive, send_with_headers)


def carpetas_internas(data_directory: Path, carpeta_copiloto: Path, carpeta_guia: Path) -> tuple[str, ...]:
    """Carpetas de sesiones que no son trabajo de Ando: detector, Copiloto y guía (fuera del uso y de las viejas)."""
    return (project_key(data_directory / "context"), project_key(data_directory / "mrs-claude"),
            project_key(data_directory / "reunion-claude"), project_key(carpeta_copiloto),
            project_key(carpeta_guia))


REUNION_ACTIVA = frozenset({"escuchando", "pausada", "sin_pc", "llena", "terminando"})


def panes_en_carpeta(snapshot: dict, carpeta: Path) -> list[str]:
    """Los panes de Claude cuyo cwd es esa carpeta (comparando rutas reales)."""
    try:
        destino = os.path.realpath(carpeta)
    except (OSError, ValueError):
        return []
    out: list[str] = []
    for agente in snapshot.get("agents", []):
        cwd, pane = agente.get("cwd"), agente.get("pane_id")
        if not (isinstance(cwd, str) and cwd and isinstance(pane, str) and pane):
            continue
        try:
            if os.path.realpath(cwd) == destino and pane not in out:
                out.append(pane)
        except (OSError, ValueError):
            continue
    return out


def frontend_dir() -> Path:
    env = os.environ.get("ORQ_FRONTEND_DIR")
    return Path(env) if env else REPO_ROOT / "frontend" / "dist"


def _armar_mudanzas(enchufe, cierres, locks, data_directory, estados, digests, push, permisos, emit_all, spawn,
                    hub) -> MudanzaService:
    backends = {getattr(b, "nombre", ""): b for b in getattr(enchufe, "backends", ())}
    herdr = next((b for n, b in backends.items() if n != "guardian"), enchufe)

    def estado_ganchos(pane: str):
        reg = estados.estado_de(pane)
        return getattr(reg, "estado", None) if reg is not None else None

    def en_store(objs, guardar):
        def fn(viejo: str, nuevo: str) -> int:
            n = sum(remapear_en(o, viejo, nuevo) for o in objs())
            if n:
                guardar()
            return n
        return fn

    def en_permisos(viejo: str, nuevo: str) -> int:
        n = 0
        for ped in list(permisos._por_id.values()):
            if ped.pane_id == viejo:
                ped.pane_id = nuevo
                n += 1
        return n

    def en_estados(viejo: str, nuevo: str) -> int:
        return 1 if estados._registros.pop(viejo, None) is not None else 0

    remapeos = [
        ("avisos", en_store(lambda: (push.avisos.items,), push.avisos._save)),
        ("permisos", en_permisos),
        ("estados", en_estados),
    ]

    def al_mudar(entry: dict) -> None:
        emit_all("mudanza", {"pane_viejo": entry.get("pane_viejo"), "pane_nuevo": entry.get("pane_nuevo"),
                             "session_id": entry.get("session_id")})
        spawn(hub.refresh(force=True))

    return MudanzaService(
        herdr=herdr,
        guardian=lambda: backends.get("guardian"),
        cierre=cierres,
        locks=locks,
        store=MudanzaStore(data_directory / "mudanzas.json"),
        estado_ganchos=estado_ganchos,
        transcript=digests.find,
        pid_vivo=pid_vivo_proc,
        remapeos=remapeos,
        al_mudar=al_mudar,
    )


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
               mcp_socket: Optional[Path] = None,
               kit_opts: Optional[dict] = None, piezas: Optional[list] = None,
               piezas_opts: Optional[dict] = None, piezas_paquete: str = "orquestador.piezas",
               reunion_opts: Optional[dict] = None,
               telemetria: Optional[Telemetria] = None, telemetria_handler=None,
               registro_dir: Optional[Path] = None) -> FastAPI:
    # entrada_interna=False: sin Host/CIDR/Tailscale/Hardening aquí; envolver con entrada.pila_para.
    if enchufe is None:
        enchufe = crear_terminales(cfg)
    digests = digests or DigestService(cfg.projects_dir())
    fondo = FondoService(digests.find)
    hub = hub or BoardHub(enchufe, digests, fondo=fondo)
    hub.pinned = frozenset(w.strip().casefold() for w in cfg.protected_workspaces)
    data_directory = state.path.parent
    env_pane = sesion_propia() if env_pane_id is None else env_pane_id
    epoch = [load_epoch(data_directory)]
    silencio.configurar(data_directory / silencio.MARCA)

    if telemetria is None:
        telemetria = Telemetria(data_directory / "telemetria", activa=lambda: cfg.telemetria_activa)

    uso = UsoStore(data_directory)
    reunion_opts = reunion_opts or {}
    carpeta_copiloto = Path(reunion_opts.get("carpeta") or CARPETA_COPILOTO)
    carpeta_guia = Path(reunion_opts.get("carpeta_guia") or CARPETA_GUIA)
    # Las sesiones del detector, del Copiloto y de la guía no son trabajo de Ando: fuera del uso y de las viejas.
    internas = carpetas_internas(data_directory, carpeta_copiloto, carpeta_guia)
    destinos_internos = {os.path.realpath(c) for c in (carpeta_copiloto, carpeta_guia)}
    hub.interna = predicado_de_carpetas(destinos_internos)
    uso_claude = ClaudeUso(cfg.projects_dir(), data_directory, excluir=internas, limits_dir=ctx_dir())
    memoria = memoria or MemoriaService(cfg, data_directory)
    locks = PaneLocks()
    hub.env_pane = env_pane
    terminales = Terminales(enchufe, hub.terminals, lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                            writes=lambda: cfg.terminales_escritura is True)
    terminales.interna = hub.interna
    seguidor = SeguidorRespuestas(telemetria.anotar)
    traspasos = TraspasoService(enchufe, state, handoffs_dir, locks, cfg.protected_workspaces, lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                                lambda event, data: emit_all(event, data), al_escribir=seguidor.escribio_colmena)

    mensajes = MensajeService(enchufe, state, lambda: hub.self_pane_id, uploads_dir, locks, cfg.protected_workspaces,
                              lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                              al_escribir=seguidor.escribio_colmena)
    pregunta_sesion = PreguntaSesionService(hub.current, digests, mensajes, cfg.protected_workspaces,
                                            lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                                            lambda: hub.refresh(force=True))
    worktrees_nt = Worktrees(data_directory)
    confianza_preparar = ConfianzaPreparar(data_directory)
    cierres = CierreService(enchufe, state, locks, lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                            cfg.protected_workspaces, lambda: hub.refresh(force=True), fondo=fondo,
                            worktrees=worktrees_nt)
    guardado = GuardadoService(cierres, enchufe, locks, call_later=lambda d, fn: asyncio.get_running_loop().call_later(d, fn),
                               emit=lambda event, data: emit_all(event, data), spawn=lambda coro: spawn(coro),
                               al_escribir=seguidor.escribio_colmena)
    limpieza = LimpiezaService(enchufe, hub, lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                               cfg.protected_workspaces, data_directory, lambda: cfg.limpieza_dias)
    transcripts = TranscriptService(digests)
    subagentes = SubagentService(digests.projects_dir, digests.find)
    library = library or Library(cfg, data_directory, secret, epoch=lambda: epoch[0], uploads_dir=uploads_dir)
    transcripts.library = library
    tasks: set = set()
    loop_ref: list = []

    def spawn(coro) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            asyncio.run(coro)
            return
        task = loop.create_task(coro)
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        vigilar(task, getattr(coro, "__qualname__", None) or repr(coro))

    def lib_observer(previous, board) -> None:
        changed = library.on_board(previous, board)

        if changed:
            spawn(asyncio.to_thread(library.index_sessions, changed))

    def lib_broadcast(ids: list) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("biblioteca", {"nuevos": ids}))

    def lib_listener(ids: list) -> None:
        if loop_ref:
            loop_ref[0].call_soon_threadsafe(lib_broadcast, ids)

    library.listeners.append(lib_listener)
    hub.observers.append(lib_observer)
    hub.observers.append(memoria.on_board)
    uploads_mod.cleanup(uploads_dir)
    voz = voz or voz_mod.VozService(cfg.voz_habilitada, cfg.voz_modelo, data_directory)
    push = push or PushService(
        data_directory,
        call_later=lambda delay, fn: asyncio.get_running_loop().call_later(delay, fn),
    )
    push.silenciada = lambda sid: sid in state.silenciadas()
    hub.observers.append(push.on_board)

    def avisos_broadcast(entry: dict) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("aviso", {"id": entry["id"]}))

    push.listeners.append(avisos_broadcast)
    push.listeners.append(seguidor.al_aviso)

    def seguidor_al_tablero(_previous, board) -> None:
        try:
            if board and board.get("terminales") != "sin_conexion":
                seguidor.revisar({a.get("session_id") for a in agentes_del_tablero(board) if a.get("session_id")})
        except Exception:
            log.debug("seguidor_al_tablero: falló (se sigue)", exc_info=True)
            pass

    hub.observers.append(seguidor_al_tablero)

    def emit_all(event: str, data: dict) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, (event, data))

    from .nudo import NudoStore
    nudo = NudoStore(lambda queue, item: hub._offer(queue, item))

    from .notas import NotasStore
    notas = NotasStore(data_directory)

    pedidos_pestana = PedidosPestanaStore()
    pedidos_pestana.on_change(lambda pid, estado: emit_all("pedido_pestana", {"id": pid, "estado": estado}))
    avisos_origen = AvisosOrigen(lambda body: mensajes.execute(body), lambda: hub.board, spawn)
    pedidos_pestana.on_descarte(avisos_origen.al_descarte)

    def telemetria_pedido(item, origen, estado, motivo) -> None:
        try:
            telemetria.anotar("pedido", **campos_pedido(item, origen, estado, motivo, pedidos_pestana.wall()))
        except Exception:
            log.debug("telemetria_pedido: falló (se sigue)", exc_info=True)
            pass

    pedidos_pestana.on_final(telemetria_pedido)
    hub.observers.append(avisos_origen.al_tablero)

    push.leidos_listeners.append(lambda tags: emit_all("avisos_leidos", {"tags": tags}))

    hub.observers.append(guardado.on_board)
    hub.replies = ReplyTracker(state)
    limiter = auth.LoginLimiter()
    dialogos = DialogService(enchufe, state, locks, transcripts, lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                             limiter, cfg.pin, verify_pin, lambda: hub.refresh(force=True), sleep=dialog_sleep)
    push.describe_blocked = dialogos.push_text
    estados = EstadoSesiones(hook_instalado=DetectorHookAndokit())
    if hasattr(enchufe, "conectar_estados"):
        enchufe.conectar_estados(estados)
    hub.estados = estados
    estados.al_cierre_diferido = hub.reaplicar
    mensajes.al_frenar = estados.interrumpir
    hub.fuente = lambda: ganchos_ajustes.fuente_estado(cfg)

    from .recarga import RecargaService, ServidorRecarga, sesiones_desde_board

    recarga_svc = RecargaService(
        sesiones=lambda: sesiones_desde_board(hub.board),
        mandar=enchufe.mandar_prompt,
        al_escribir=seguidor.escribio_colmena,
        marcar_silencio=silencio.marcar,
        self_pane=lambda: hub.self_pane_id,
        protected_panes=lambda: {p for p in (hub.self_pane_id, env_pane) if p},
    )

    def _recarga_al_estado(pane_id: str, _evento: str) -> None:
        spawn(recarga_svc.al_cambio(pane_id))

    def _recarga_al_board(_previous, _board) -> None:
        spawn(recarga_svc.al_cambio(None))

    estados.observadores.append(_recarga_al_estado)
    hub.observers.append(_recarga_al_board)

    def avisar_pedido(p) -> None:
        board = hub.board or {}
        name = agentes_por_pane(board).get(p.pane_id, ("Sesión", {}))[0]
        texto = PUSH_TEXTS.get(p.herramienta, "Quiere usar una herramienta")
        push.avisar_bloqueo(p.session_id, name, texto)

    def estado_pane(pane_id: str) -> str | None:
        board = hub.board
        if not board:
            return None
        agentes = agentes_por_pane(board)
        if pane_id not in agentes:
            return None
        agent = agentes[pane_id][1]
        fuente = ganchos_ajustes.fuente_estado(cfg)
        status = agent.get("status") if fuente == "herdr" else agent.get("status_herdr")
        return status if isinstance(status, str) else None

    permisos = PermisosService(
        AuditoriaPermisos(data_directory / "permisos.jsonl"),
        locks,
        espera=lambda: ganchos_ajustes.permisos_espera(cfg),
        desde_app=lambda: ganchos_ajustes.permisos_desde_app(cfg),
        avisar=avisar_pedido,
        al_cambiar=lambda: None,
        estado_pane=estado_pane,
        al_decidir=seguidor.al_permiso,
    )

    def permisos_broadcast() -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("permisos", {"pedidos": permisos.listar()}))

    permisos.al_cambiar = permisos_broadcast
    dialogos.permisos = permisos

    _permisos_observer_tasks: set = set()

    def permisos_observer(_previous, board) -> None:
        if not board or board.get("terminales") == "sin_conexion":
            return
        panes_abiertos = {
            item.get("pane_id")
            for item in permisos.listar()
            if item.get("estado") == "abierto" and item.get("pane_id")
        }
        if not panes_abiertos:
            return
        agentes = agentes_por_pane(board)
        fuente = ganchos_ajustes.fuente_estado(cfg)
        for pane in panes_abiertos:
            if pane not in agentes:
                status = None
            else:
                agent = agentes[pane][1]
                status = agent.get("status") if fuente == "herdr" else agent.get("status_herdr")
                if not isinstance(status, str):
                    continue
            coro = permisos.observar_herdr(pane, status)
            tarea = asyncio.create_task(coro)
            _permisos_observer_tasks.add(tarea)
            tarea.add_done_callback(_permisos_observer_tasks.discard)
            vigilar(tarea, getattr(coro, "__qualname__", None) or repr(coro))

    hub.observers.append(permisos_observer)
    def _nombre_sesion_permiso(pane_id: str, session_id: str) -> tuple[str, str]:
        board = hub.board
        if board:
            nombres = nombres_herdr(board)
            for agent in agentes_del_tablero(board):
                if agent.get("pane_id") == pane_id and agent.get("session_id") == session_id:
                    nom = nombres.get(session_id) or agent.get("label") or pane_id
                    return nom, pane_id
        return pane_id, pane_id

    mudanzas = _armar_mudanzas(enchufe, cierres, locks, data_directory, estados, digests, push, permisos, emit_all,
                               spawn, hub)
    if mrs is None:
        from .mrs import MrsService, ajustes_desde_config
        mrs = MrsService(data_directory, ajustes=ajustes_desde_config(cfg))
    mrs.board = lambda: hub.board
    mrs.presente = push.presencia.present
    mrs.avisar = push.dispatch_mr
    mrs.find_transcript = digests.find

    async def mrs_enviar(pane_id: str, texto: str, ident: str) -> None:
        try:
            await mensajes.execute(MensajeBody(id=ident, pane_id=pane_id, texto=texto, origen="pedido-mr", destino="MR"))
        except TraspasoError as exc:
            raise GitlabError(exc.status, exc.detail)

    mrs.enviar = mrs_enviar
    redactor = redactor or Redactor(cfg, uso, data_directory, data_directory / "mrs-claude")
    cambios_svc = CambiosService(bases_get=state.base_cambios)
    from .cambios_escritura import auditoria_en_archivo
    from .commit_mensaje import PropuestasCommit
    from .indice import IndiceService
    from .nueva_terminal import validar_carpeta as _validar_carpeta

    def _repo_permitido(top: str) -> bool:
        try:
            return _validar_carpeta(top, cfg.plan_cwds_con_self()) == top
        except TraspasoError:
            return False
    from .papelera_git import Papelera
    indice_svc = IndiceService(auditoria=auditoria_en_archivo(data_directory / "git-escritura.log"),
                               papelera=Papelera(data_directory / "papelera"), permitida=_repo_permitido)
    propuestas_commit = PropuestasCommit()

    def mrs_broadcast(version: int) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("mrs", {"version": version}))

    mrs.listeners.append(mrs_broadcast)
    dist = dist if dist is not None else frontend_dir()
    build_cache: dict = {}
    sombra = Sombra(data_directory)
    hub.sombra = sombra

    app = FastAPI(title="Colmena", docs_url=None, redoc_url=None, openapi_url=None)
    cupos_vivo = terminal_vivo.Cupos()
    app.state.cupos_vivo = cupos_vivo
    app.state.library = library
    app.state.notas = notas
    app.state.telemetria = telemetria
    app.state.telemetria_handler = telemetria_handler
    app.state.locks = locks
    app.state.terminales = terminales
    app.state.dialogos = dialogos
    app.state.secret = secret
    app.state.hub = hub
    app.state.state = state
    app.state.limpieza = limpieza
    app.state.guardado = guardado
    app.state.memoria = memoria
    app.state.mrs = mrs
    app.state.enchufe = enchufe
    app.state.sombra = sombra
    app.state.estados = estados
    app.state.uso_claude = uso_claude
    # El tablero no escanea transcripts: lee lo último y el loop de abajo los escanea.
    hub.uso_hoy = lambda: uso_claude.por_sesion_hoy(escanear=False)
    app.state.recarga = recarga_svc
    app.state.nudo = nudo
    app.state.permisos = permisos
    app.state.mudanzas = mudanzas
    app.state.ir_a_pc = IrAPc()
    app.state.epoch = lambda: epoch[0]

    def vivo_habilitado() -> bool:
        return isinstance(cfg.terminales, dict) and cfg.terminales.get("vivo") is True

    def _tamano_vivo() -> tuple[int, int]:
        try:
            aj = ajustes_de(cfg.guardian if isinstance(cfg.guardian, dict) else None, os.environ)
            return (aj.columnas, aj.filas)
        except ConfigInvalida:
            return (120, 40)

    async def _abrir_vivo_default(sid: str):
        if not hasattr(enchufe, "abrir_vivo"):
            raise NoDisponible("el guardián no está configurado")
        return await enchufe.abrir_vivo(sid, tamano=_tamano_vivo())

    async def _abrir_vivo(sid: str):
        fn = getattr(app.state, "abrir_vivo", None)
        if fn is not None:
            return await fn(sid)
        return await _abrir_vivo_default(sid)

    if entrada_interna:
        app.add_middleware(HardeningMiddleware, app_origin=cfg.app_origin)
        app.add_middleware(auth.TailscaleUserMiddleware, user=cfg.tailscale_user, estricto=False)
        app.add_middleware(auth.CidrMiddleware, networks=auth.parse_networks(cfg.allowed_cidrs))
    app.add_middleware(SecurityMiddleware, csp=build_csp(cfg.viewer_origin))
    app.add_middleware(GZipMiddleware, minimum_size=1024)

    public = APIRouter(prefix="/api")
    api = APIRouter(prefix="/api", dependencies=[Depends(auth.require_session)])
    public.include_router(actualizacion_router(data_directory / "actualizaciones", lambda: cfg.app_origin))

    api.include_router(tablero_router(hub=hub, state=state, emit_all=emit_all, app_state=app.state))
    api.include_router(sesiones_router(digests=digests, enchufe=enchufe, handoffs_dir=handoffs_dir, hub=hub, mensajes=mensajes, pregunta_sesion=pregunta_sesion, traspasos=traspasos))

    api.include_router(cierre_router(cierres=cierres, guardado=guardado, mudanzas=mudanzas, sombra=sombra))

    api.include_router(limpieza_router(cierres=cierres, guardado=guardado, hub=hub, limpieza=limpieza,
                                       copias_huerfanas=lambda abiertos: tacciones.copias_huerfanas(abiertos)))

    api.include_router(permisos_router(dialogos=dialogos, hub=hub, permisos=permisos))



    async def tnotify(title: str, body: str, tag: str, pane_id: str = "") -> None:
        await asyncio.wait_for(push.dispatch_terminal(title, body, tag, pane_id), 3)

    def escritura() -> bool:
        # Solo un `true` de TOML: un "false" entre comillas o cualquier otro valor deja la escritura apagada.
        return cfg.terminales_escritura is True

    def sesiones_abiertas() -> set[str]:
        board = hub.board or {}
        out: set[str] = set()
        for agent in board.get("agents", []):
            sess = agent.get("agent_session") or {}
            if sess.get("kind") == "id" and isinstance(sess.get("value"), str):
                out.add(sess["value"])
        for agent in agentes_del_tablero(board):
            sid = agent.get("session_id")
            if isinstance(sid, str) and sid:
                out.add(sid)
        return out

    viejas = SesionesViejas(
        cfg.projects_dir(),
        plan_cwds=lambda: cfg.plan_cwds,
        excluir_carpetas=internas,
        abiertas=sesiones_abiertas,
    )

    tacciones = tacc.TerminalActions(terminales, enchufe, locks, tacc.Audit(data_directory),
                                     escritura, tnotify,
                                     tacc.rapidos_validos(cfg.terminales_comandos_rapidos),
                                     limiter=limiter, verify=verify_pin, pin=cfg.pin,
                                     plan_cwds=lambda: cfg.plan_cwds,
                                     sesiones_viejas=viejas, estados=estados,
                                     worktrees=worktrees_nt, cierres=cierres,
                                     fijados=lambda: hub.pinned,
                                     confianza=confianza_preparar, preparar=lambda: cfg.preparar,
                                     puertos_colmena=lambda: frozenset({cfg.port, cfg.viewer_port}),
                                     cwd_de_pane=lambda pane: next(
                                         ((a["cwd"], a.get("title") or pane, a.get("session_id") or "")
                                          for a in agentes_del_tablero(hub.board or {})
                                          if a.get("pane_id") == pane and a.get("cwd")), None))
    app.state.tacciones = tacciones
    comando_sesion = ComandoSesionService(lambda: hub.refresh(force=True), digests, enchufe, locks, tacciones.audit,
                                          tacciones.limit, escritura, tnotify,
                                          lambda: {p for p in (hub.self_pane_id, env_pane) if p},
                                          protected_workspaces=cfg.protected_workspaces,
                                          anotar=telemetria.anotar)
    app.state.comando_sesion = comando_sesion
    app.state.pedidos_pestana = pedidos_pestana
    pedidos_pestana.on_registro(lambda e: tacciones.audit.write({
        "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"), "accion": "pedido_pestana",
        "pedido_accion": e["pedido_accion"], "via": e["via"], "pane_id": e["pane_id"],
        "session_id": e["session_id"], "ok": e["resultado"] == "creado",
        "error": "" if e["resultado"] == "creado" else e["resultado"]}))
    app.state.mensajes = mensajes
    app.state.pregunta_sesion = pregunta_sesion



    async def pegar_mensajes_nuevos(creado: dict, base_id: str, destino: str, origen: str = "manual") -> list:
        """Pega el mensaje inicial en cada Claude recién abierto; devuelve las filas que no se pudieron pegar."""
        sin_pegar: list = []
        for fila in creado.get("detalle") or []:
            if fila.get("tipo") != "claude" or not fila.get("mensaje"):
                continue
            if not fila.get("pegado"):
                sin_pegar.append(fila)
                continue
            cuerpo = MensajeBody(id=f"{base_id}-{fila['pane_id'].replace(':', '')[:8]}", pane_id=fila["pane_id"],
                                 texto=fila["mensaje"], origen=origen, destino=destino[:200])
            try:
                await mensajes.execute(cuerpo)
            except TraspasoError:
                sin_pegar.append(fila)
        if sin_pegar:
            try:
                await tnotify("No pude pegar el mensaje",
                              "La tarea quedó sin pegar en la sesión nueva: pegala a mano.",
                              "terminal-pedido-sin-pegar", sin_pegar[0]["pane_id"])
            except Exception:
                log.warning("nueva-tarea: no pude avisar que no pegó", exc_info=True)
        return sin_pegar

    # ---- copiloto de reuniones
    reunion_tareas: set = set()

    def lanzar_reunion(coro) -> None:
        task = asyncio.get_running_loop().create_task(coro)
        reunion_tareas.add(task)
        task.add_done_callback(reunion_tareas.discard)
        vigilar(task, getattr(coro, "__qualname__", None) or repr(coro))

    ajustes_reu = ajustes_reunion(cfg.reunion)

    def protegidos_copiloto() -> list[str]:
        """Lo que el Copiloto nunca lee: el repo de Colmena (configurado y real) y el data dir."""
        rutas = [*rutas_protegidas(os.environ), str(data_directory), str(cfg.self_repo_path())]
        return list(dict.fromkeys(rutas))
    ctx_reunion: list = [tacc.Ctx(ip="127.0.0.1", device="copiloto")]

    async def cerrar_pane_copiloto(pane_id: str) -> None:
        """Cierra la pestaña del Copiloto, solo si ese pane es lo único que hay en ella."""
        snap = await terminales.snapshot(fresh=True)
        tab_id = (merged_panes(snap).get(pane_id) or {}).get("tab_id")
        if not tab_id:
            return
        vista = await cierres.preview(PreviewBody(tipo="tab", target_id=tab_id))
        if [p.get("pane_id") for p in vista.get("panes", [])] != [pane_id]:
            log.warning("reunión: la pestaña del Copiloto tiene otras terminales, no la cierro")
            return
        await cierres.execute(CierreBody(id=f"cop-cerrar-{uuid.uuid4().hex[:12]}", tipo="tab", target_id=tab_id,
                                         huella=vista["huella"], origen="manual", destino="Copiloto"),
                              guardado="saltado", forzar=True)

    detector_reu = Detector(cfg, uso, data_directory / "reunion-claude", ajustes_reu, runner=reunion_opts.get("runner"))
    puente_reu = PuenteCopiloto(tacciones, pegar_mensajes_nuevos, mensajes, ctx=lambda: ctx_reunion[0],
                                carpeta=carpeta_copiloto, home=Path.home(), extra=[], cerrar_pane=cerrar_pane_copiloto,
                                protegidos=protegidos_copiloto, transcripts=cfg.projects_dir(),
                                regla=reunion_opts.get("regla", REPO_ROOT / "kit" / "reglas" / "copiloto" / "copiloto.md"))
    reunion = ReunionStore(
        emitir=emit_all,
        programar=reunion_opts.get("programar") or (lambda d, fn: asyncio.get_running_loop().call_later(d, fn)),
        lanzar=lanzar_reunion, clock=time.time, detector=detector_reu, puente=puente_reu,
        biblioteca=SimpleNamespace(guardar=library.agregar_reunion), journal_dir=data_directory / "reuniones",
        ajustes=ajustes_reu, registrar_foto=nudo.registrar_foto, notas=notas,
        guardar_memoria=reunion_opts.get("guardar_memoria") or guardador_memoria_trabajo(cfg))
    estados.al_stop.append(reunion.al_stop)
    app.state.reunion = reunion
    app.state.reunion_tareas = reunion_tareas

    # ---- guía por atajo
    puente_guia = PuenteGuia(tacciones, pegar_mensajes_nuevos, mensajes,
                             ctx=lambda: tacc.Ctx(ip="127.0.0.1", device="guia"), carpeta=carpeta_guia,
                             cerrar_pane=cerrar_pane_copiloto, protegidos=protegidos_copiloto,
                             transcripts=cfg.projects_dir(),
                             regla=reunion_opts.get("regla_guia", REPO_ROOT / "kit" / "reglas" / "guia" / "guia.md"))

    def soltar_nudo_guia(pane: str) -> None:
        """Suelta el nudo solo si lo tiene el ayudante de la guía (no le saca el nudo a otra sesión)."""
        dueno = nudo.dueno()
        if dueno is not None and dueno[0] == pane:
            nudo.soltar(limpiar=True)

    guia = GuiaStore(
        puente=puente_guia, ofrecer=lambda q, item: hub._offer(q, item),
        programar=reunion_opts.get("programar") or (lambda d, fn: asyncio.get_running_loop().call_later(d, fn)),
        lanzar=lanzar_reunion, pc_objetivo=nudo.pc_objetivo,
        reunion_activa=lambda: (reunion.snapshot() or {}).get("estado") in REUNION_ACTIVA,
        registrar_foto=nudo.registrar_foto, soltar_nudo=soltar_nudo_guia, anotar=telemetria.anotar)
    nudo.es_guia = guia.es_guia
    nudo.al_dibujo_guia = guia.al_senalar
    estados.al_stop.append(guia.al_stop)
    app.state.guia = guia
    app.state.puente_guia = puente_guia

    async def cerrar_guias_huerfanas() -> None:
        """Al arrancar: cierra los ayudantes de guía que quedaron de la corrida anterior (nadie los usa)."""
        try:
            snap = await terminales.snapshot(fresh=True)
        except (TerminalesError, OSError, ValueError):
            log.warning("guía: no pude ver las terminales para cerrar ayudantes huérfanos")
            return
        for pane in panes_en_carpeta(snap, carpeta_guia):
            if pane == guia.snapshot()["pane"]:
                continue
            try:
                await puente_guia.cerrar_pane(pane)
            except Exception:
                log.exception("guía: no pude cerrar el ayudante huérfano %s", pane)

    def repos_reunion() -> list[dict]:
        out: list[dict] = []
        vistos: set = set()
        copiloto_real = os.path.realpath(carpeta_copiloto)
        protegidos = protegidos_copiloto()

        def sumar(real: str) -> None:
            if real in vistos or real == copiloto_real or len(out) >= REPOS_REUNION_MAX:
                return
            if relacionada(real, protegidos):
                return
            vistos.add(real)
            out.append({"ruta": real, "nombre": os.path.basename(real) or real})

        dev = Path.home() / "development"
        try:
            hijos = sorted(dev.iterdir(), key=lambda x: x.name.casefold())[:DEV_ESCANEO_MAX]
        except OSError:
            hijos = []
        for hijo in hijos:
            if hijo.name.startswith(".") or hijo.is_symlink() or not hijo.is_dir():
                continue
            sumar(os.path.realpath(hijo))
        for agente in agentes_del_tablero(hub.board or {}):
            cwd = agente.get("cwd")
            if not isinstance(cwd, str) or not cwd:
                continue
            try:
                sumar(validar_carpeta(cwd, cfg.plan_cwds_con_self()))
            except TraspasoError:
                continue
        return out

    api.include_router(reunion_router(reunion=reunion, guia=guia, repos_reunion=repos_reunion, ctx_reunion=ctx_reunion,
                                      tctx=tctx, lanzar_reunion=lanzar_reunion))
    api.include_router(guia_router(guia))
    api.include_router(eventos_router(build_cache=build_cache, build_id=build_id, cfg=cfg, dist=dist, guia=guia, hub=hub,
                                      keepalive=lambda: KEEPALIVE, nudo=nudo, push=push, reunion=reunion))

    # ── despertadores: mensajes de una sola vez que sobreviven al reinicio ──
    from .despertadores import SIN_TABLERO, Despertadores, FiltroStop
    from .despertadores_api import build_router as despertadores_router

    ws_protegidos = {w.strip().casefold() for w in (cfg.protected_workspaces or [])}

    def _agente_del_board(pane_id: str) -> Optional[tuple[str, dict]]:
        for ws in (hub.board or {}).get("workspaces", []):
            for tab in ws.get("tabs", []):
                for agent in tab.get("agents", []):
                    if agent.get("pane_id") == pane_id:
                        return ws.get("label") or agent.get("title") or pane_id, agent
        return None

    def _estado_para_despertar(pane_id: str) -> Optional[str]:
        if hub.board is None:  # recién arrancado: sin el primer snapshot no se sabe si la sesión está
            return SIN_TABLERO
        hallado = _agente_del_board(pane_id)
        return None if hallado is None else (hallado[1].get("status") or "unknown")

    def _destino_prohibido(pane_id: str) -> Optional[str]:
        if pane_id in {p for p in (hub.self_pane_id, env_pane) if p}:
            return "No se le puede programar un despertador al orquestador."
        for ws in (hub.board or {}).get("workspaces", []):
            if (ws.get("label") or "").strip().casefold() not in ws_protegidos:
                continue
            if any(a.get("pane_id") == pane_id for tab in ws.get("tabs", []) for a in tab.get("agents", [])):
                return "Esa sesión está en el workspace protegido: no se le programan despertadores."
        return None

    async def _mandar_despertador(pane_id: str, texto: str, ident: str) -> None:
        hallado = _agente_del_board(pane_id)
        await mensajes.execute(MensajeBody(id=ident[:64], pane_id=pane_id, texto=texto[:MAX_TEXT], origen="programada",
                                           destino=hallado[0] if hallado else pane_id))

    async def _avisar_despertador(titulo: str, cuerpo: str, pane_id: str) -> None:
        await tnotify(titulo, cuerpo, f"dsp-{pane_id}", pane_id)

    despertadores = Despertadores(data_directory, mandar=_mandar_despertador, estado_de=_estado_para_despertar,
                                  avisar=_avisar_despertador, emit=lambda: emit_all("despertadores", {}),
                                  destino_prohibido=_destino_prohibido)
    app.state.despertadores = despertadores
    filtro_stop = FiltroStop(estados)

    # ── vigilancia de pipelines: solo lee GitLab; el error de un job va a la sesión con Mandar / No ──
    from .vigilancia import VigilanciaPipelines, es_comando_de_push

    async def _pipeline_fallo(info: dict) -> None:
        cuerpo = f"{info['repo_corto']} !{info['iid']} · {info['job']['nombre'] or 'job'}"
        if info.get("auto"):
            try:
                await vigilancia.mandar(info["project_id"], info["iid"], info["job"]["id"], info["session_id"])
                await tnotify("Falló el pipeline", f"{cuerpo} · se lo mandé a {info['nombre_sesion']}",
                              f"mr-error-{info['ref']}", info.get("pane_id") or "")
                return
            except GitlabError as exc:
                log.info("envío automático del job falló: %s", exc.detail)
        item, _motivo = pedidos_pestana.crear("", f"Falló {info['job']['nombre'] or 'un job'} en {info['titulo']}", None,
                                              {"pane_id": "", "nombre": "Colmena", "session_id": ""},
                                              accion="mr_error", mr_error=info, via="colmena")
        if item is not None:
            spawn(push.dispatch_pestana(item["id"], "Falló el pipeline", cuerpo))

    vigilancia = VigilanciaPipelines(mrs, al_terminar=despertadores.pipeline_termino, al_fallo=_pipeline_fallo)
    app.state.vigilancia = vigilancia

    def _despertadores_al_estado(pane_id: str, evento: str) -> None:
        if filtro_stop.es_fin_de_turno(pane_id, evento):
            spawn(despertadores.al_stop(pane_id))
            hallado = _agente_del_board(pane_id)
            sid = hallado[1].get("session_id") if hallado else None
            if sid and vigilancia.pendiente_de(sid):
                spawn(vigilancia.al_stop(sid))

    estados.observadores.append(_despertadores_al_estado)

    async def despertadores_startup():
        if not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(despertadores.bucle())

    app.router.on_startup.append(despertadores_startup)
    api.include_router(despertadores_router(despertadores, lambda p: (_agente_del_board(p) or (None,))[0]))

    def agendar_programada_unica(item: dict) -> float:
        """Aprobó Ando el pedido de otra sesión: queda un despertador persistente. Devuelve los segundos que faltan
        (0 para los de evento). Idempotente por id de pedido."""
        prog = item["programada"]
        origen = item.get("origen") or {}
        d = despertadores.crear(destino={"pane_id": prog["pane_id"], "nombre": prog.get("nombre") or prog["pane_id"]},
                                texto=item["mensaje"],
                                disparo=prog.get("disparo") or {"tipo": "hora", "hora": prog.get("cuando")},
                                origen={"tipo": "sesion", "pane_id": origen.get("pane_id"),
                                        "nombre": origen.get("nombre")},
                                ident=item["id"])
        return max(0.0, (d.get("vence") or 0) - datetime.now().timestamp()) if d.get("vence") else 0.0

    app.state.agendar_programada_unica = agendar_programada_unica


    rutas_publicas, rutas_sesion = auth_routers(cfg=cfg, data_directory=data_directory, epoch=epoch, limiter=limiter, secret=secret,
                                                tacciones=tacciones)
    public.include_router(rutas_publicas)
    api.include_router(rutas_sesion)

    api.include_router(pedidos_router(cierres=cierres, despertadores=despertadores, guardado=guardado,
                                      mensajes=mensajes, pedidos_pestana=pedidos_pestana, pegar_mensajes_nuevos=pegar_mensajes_nuevos,
                                      push=push, tacciones=tacciones, tnotify=tnotify, vigilancia=vigilancia))

    api.include_router(terminales_router(comando_sesion=comando_sesion, escritura=escritura, pegar_mensajes_nuevos=pegar_mensajes_nuevos,
                                         tacciones=tacciones, terminales=terminales, vivo_habilitado=vivo_habilitado))

    api.include_router(transcripts_router(hub=hub, subagentes=subagentes, transcripts=transcripts))


    api.include_router(adjuntos_router(uploads_dir, voz))

    api.include_router(uso_router(hub=hub, uso_claude=uso_claude))


    api.include_router(memoria_router(memoria))
    api.include_router(biblioteca_router(library))

    async def enviar_cierre_dia(endpoint: Optional[str] = None) -> int:
        board = hub.board
        msgs = state.messages()
        now = datetime.now().astimezone()
        ramas = await ramas_sin_integrar(board, msgs, now)
        contenido = contenido_cierre_dia(board, msgs, now, ramas=ramas)
        if contenido is None:
            return 0
        frase = frase_resumen_cierre(contenido)
        return await push.dispatch_cierre(frase, endpoint)

    api.include_router(avisos_router(push=push, hub=hub, mrs=mrs, nudo=nudo, enviar_cierre_dia=enviar_cierre_dia))

    cierre_aviso = CierreDiaAviso(data_directory, lambda: cfg.cierre_hora, lambda: cfg.cierre_dias, enviar_cierre_dia)

    vigia_entornos = VigiaEntornos(entornos_docker_bin(cfg) or None, push.dispatch_entorno)

    def _sesiones_para_trabas() -> list:
        out = []
        for agent in agentes_del_tablero(hub.board or {}):
            sid = agent.get("session_id")
            if not sid:
                continue
            reg = estados.estado_de(agent.get("pane_id") or "")
            trabajando = agent.get("status") == "working" or (reg is not None and reg.estado == "working")
            out.append({"session_id": sid, "pane_id": agent.get("pane_id") or "",
                        "title": agent.get("doing") or agent.get("title") or "La sesión",
                        "status": "working" if trabajando else (agent.get("status") or "unknown")})
        return out

    def _subagentes_activos(sid: str) -> bool:
        return any(i.get("estado") == "trabajando" for i in (subagentes.listar(sid) or []))

    async def _avisar_traba(sesion: dict, traba) -> None:
        await push.dispatch_traba(sesion["title"], traba.detalle, sesion["session_id"], sesion["pane_id"])

    vigia_trabas = VigiaTrabas(
        sesiones=_sesiones_para_trabas,
        ruta=digests.find,
        fondo=fondo.for_session,
        subagentes_activos=_subagentes_activos,
        avisar=_avisar_traba,
        silenciada=lambda sid: sid in state.silenciadas(),
        al_cambiar=lambda: hub.reaplicar(),
        al_traba=lambda ev: telemetria.anotar("traba", **ev),
        umbrales=UmbralesTrabas.de_dict(cfg.trabas),
    )
    hub.trabas = vigia_trabas.traba_de
    app.state.vigia_trabas = vigia_trabas

    async def escanear_uso_periodicamente() -> None:
        while True:
            try:
                await asyncio.to_thread(uso_claude.scan)
            except Exception:
                log.exception("no pude escanear el uso de Claude")
            await asyncio.sleep(RESCAN_THROTTLE)

    inicio_piezas: list = []
    cierre_piezas: list = []

    async def push_startup():
        hub.set_keep_alive(push.active)
        for fn in list(inicio_piezas):
            try:
                resultado = fn()
                if inspect.isawaitable(resultado):
                    await resultado
            except Exception:
                log.exception("una pieza falló al iniciar")
        if parse_hora(cfg.cierre_hora) and not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(cierre_aviso.run())
        if not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(vigia_entornos.run())
            spawn(vigia_trabas.run())
        loop_ref[:] = [asyncio.get_running_loop()]
        try:
            telemetria.borrar_viejos()
        except Exception:
            log.exception("no pude borrar la telemetría vieja")
        try:
            reunion.recuperar()
        except Exception:
            log.exception("no pude recuperar las reuniones del diario")
        try:
            puente_reu.borrar_capturas()
        except OSError:
            log.exception("no pude borrar las capturas viejas del Copiloto")
        try:
            puente_guia.borrar_capturas()
        except OSError:
            log.exception("no pude borrar las capturas viejas de la guía")
        try:
            puente_guia.borrar_transcripts()
        except OSError:
            log.exception("no pude borrar los transcripts viejos de la guía")
        lanzar_reunion(cerrar_guias_huerfanas())
        if not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(asyncio.to_thread(library.index_all))
            spawn(asyncio.to_thread(library.run_capturas_backfill))
            spawn(escanear_uso_periodicamente())
            memoria.fondo()
            spawn(devolver_periodicamente())
            if mrs.habilitado and mrs.disponible():
                spawn(mrs.run())

    app.router.on_startup.append(push_startup)

    async def piezas_shutdown():
        for fn in list(cierre_piezas):
            try:
                resultado = fn()
                if inspect.isawaitable(resultado):
                    await resultado
            except Exception:
                log.exception("una pieza falló al cerrar")

    app.router.on_shutdown.append(piezas_shutdown)

    def state_shutdown() -> None:
        for nombre, flush in (("estado", state.flush), ("biblioteca", library.flush), ("notas", notas.flush)):
            try:
                flush()
            except Exception:
                log.exception("no pude guardar %s al apagar", nombre)

    app.router.on_shutdown.append(state_shutdown)

    def _cabeza_de_pane(pane: str, carpeta: str) -> dict:
        from .nueva_tarea import cabeza_de

        sesion = tacciones.cwd_de_pane(pane)
        if not sesion:
            raise TraspasoError(400, "No encuentro esa sesión")
        return {**cabeza_de(sesion[0], carpeta), "nombre": sesion[1]}

    pedidos_sesion = PedidosSesion(pedidos_pestana, lambda: hub.board, cfg, push, spawn, cierres,
                                   cabeza_de_pane=_cabeza_de_pane)
    pedidos_sesion.despertadores = despertadores
    app.state.pedidos_sesion = pedidos_sesion

    def _pestana_desde_bash(msg, pane: str | None) -> None:
        if not pane:
            return
        datos = msg.datos if isinstance(msg.datos, dict) else {}
        if datos.get("tool_name") != "Bash":
            return
        entrada = datos.get("tool_input")
        cmd = entrada.get("command") if isinstance(entrada, dict) else None
        if not isinstance(cmd, str):
            return
        payload = pedido_desde_comando_bash(cmd)
        if not payload:
            return
        sid = msg.ids.claude or ""
        nombre, donde = _nombre_sesion_permiso(pane, sid)
        pedidos_sesion.desde_marca(payload, pane, sid, nombre)

    def _vigilar_si_empujo(msg) -> None:
        datos = msg.datos if isinstance(msg.datos, dict) else {}
        entrada = datos.get("tool_input")
        if datos.get("tool_name") == "Bash" and isinstance(entrada, dict) and msg.ids.claude \
                and es_comando_de_push(entrada.get("command")):
            vigilancia.vigilar_sesion(msg.ids.claude)

    def _post_tool_use(msg, pane: str | None) -> None:
        _pestana_desde_bash(msg, pane)
        _vigilar_si_empujo(msg)

    app.state.pestana_desde_bash = _pestana_desde_bash
    app.state.vigilar_si_empujo = _vigilar_si_empujo
    def _al_evento_trabas(msg, pane: str | None) -> None:
        sid = msg.ids.claude
        if not sid:
            return
        if msg.evento == "UserPromptSubmit":
            seguidor.al_prompt(sid, pane)
            vigia_trabas.rearmar(sid)
        else:
            spawn(vigia_trabas.revisar(sid))

    seguidor_cierres = SeguidorCierres(telemetria.anotar)
    def _al_stop(msg) -> None:
        seguidor_cierres.al_stop(msg)
        avisos_copia = getattr(app.state, "avisos_copia", None)
        if avisos_copia is not None:
            avisos_copia.al_stop(msg)

    enrutador = Enrutador(estados, permisos, hub, post_tool_use=_post_tool_use, al_evento=_al_evento_trabas,
                          al_stop=_al_stop)

    if ganchos_socket is not None:
        from .ganchos.canal import ServidorGanchos

        ganchos_srv = ServidorGanchos(enrutador.manejar)
        app.state.ganchos = ganchos_srv

        async def ganchos_startup():
            try:
                await ganchos_srv.abrir(ganchos_socket)
            except (PermissionError, OSError) as exc:
                log.error("no se pudo abrir el canal de ganchos: %s", exc)

        async def ganchos_shutdown():
            tareas = list(_permisos_observer_tasks)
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
            await permisos.cerrar_todo()
            await ganchos_srv.cerrar()

        app.router.on_startup.append(ganchos_startup)
        app.router.on_shutdown.append(ganchos_shutdown)
    else:
        app.state.ganchos = None

        async def permisos_shutdown():
            await permisos.cerrar_todo()

        app.router.on_shutdown.append(permisos_shutdown)

    async def _tablero_mcp() -> list[dict]:
        """Sesiones de Claude para el MCP. Solo las del guardián traen `pid_claude`: las de herdr no se
        identifican por el canal y siguen pidiendo por la marca."""
        tab = await enchufe.tablero()
        espacios = {e.id: e.nombre for e in tab.espacios}
        filas = []
        for s in tab.sesiones:
            if s.programa != "claude":
                continue
            nombre, _ = _nombre_sesion_permiso(s.id, s.claude_session_id or "")
            filas.append({"id": s.id, "nombre": nombre, "estado": s.estado, "claude_session_id": s.claude_session_id,
                          "pid_claude": s.pid_claude, "modo": s.modo, "cwd": s.cwd,
                          "tarjeta": espacios.get(s.espacio_id, "")})
        return filas

    ops_lectura = OpsLectura(_tablero_mcp, digests.find, pedidos_pestana, buscador_memoria_trabajo(cfg),
                             es_interna=hub.interna)
    ops_acciones = OpsAcciones(pedidos_sesion, pedidos_pestana, _tablero_mcp)
    app.state.mcp_ops = {**ops_lectura.handlers(), **ops_acciones.handlers(),
                         **OpsCommit(propuestas_commit).handlers()}
    if mcp_socket is not None:
        mcp_srv = ServidorMcp(_tablero_mcp, app.state.mcp_ops)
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
    else:
        app.state.mcp = None

    if recarga_socket is not None:
        recarga_srv = ServidorRecarga(recarga_svc.pedir)
        app.state.recarga_socket = recarga_srv

        async def recarga_startup():
            try:
                await recarga_srv.abrir(recarga_socket)
            except (PermissionError, OSError) as exc:
                log.error("no se pudo abrir el socket de recarga: %s", exc)

        async def recarga_shutdown():
            try:
                await asyncio.wait_for(recarga_svc.esperar_envios(), 5)
            except asyncio.TimeoutError:
                log.warning("timeout esperando envíos de recarga en curso")
            await recarga_srv.cerrar()

        app.router.on_startup.append(recarga_startup)
        app.router.on_shutdown.append(recarga_shutdown)
    else:
        app.state.recarga_socket = None

    if nudo_socket is not None:
        from .nudo import ServidorNudo, crear_manejador
        nudo_srv = ServidorNudo(crear_manejador(nudo, lambda: hub.board))
        app.state.nudo_socket = nudo_srv

        async def nudo_startup():
            try:
                await nudo_srv.abrir(nudo_socket)
            except (PermissionError, OSError) as exc:
                log.error("no se pudo abrir el socket del nudo: %s", exc)

        app.router.on_startup.append(nudo_startup)
        app.router.on_shutdown.append(nudo_srv.cerrar)
    else:
        app.state.nudo_socket = None

    app.include_router(vivo_router(abrir_vivo=_abrir_vivo, app_state=app.state, cupos_vivo=cupos_vivo, enchufe=enchufe,
                                   escritura=escritura, secret=secret, tacciones=tacciones, vivo_habilitado=vivo_habilitado))


    # ── [pista-A] comentarios del diff ──
    from .comentarios_diff import build_router as comentarios_router
    api.include_router(comentarios_router(hub=hub, cambios_svc=cambios_svc, mensajes=mensajes, cfg=cfg, state=state))
    from .cambios_escritura import build_router as commitear_router
    api.include_router(commitear_router(hub=hub, cfg=cfg, indice_svc=indice_svc, propuestas=propuestas_commit,
                                        mensajes=mensajes))
    # (fin pista-A)
    # ── [pista-B] MR a la sesión ──
    async def mrs_enviar_origen(pane_id: str, texto: str, ident: str, origen: str) -> None:
        try:
            destino = {"mr-job": "MR job", "mr-hilo": "MR hilo"}.get(origen, "MR")
            await envio_sesion.mandar(mensajes, pane_id=pane_id, texto=texto, origen=origen, ident=ident, destino=destino)
        except TraspasoError as exc:
            raise GitlabError(exc.status, exc.detail)

    mrs.enviar_origen = mrs_enviar_origen
    # (fin pista-B)
    # ── [pista-C] uso del plan ──

    # (fin pista-C)
    # ── [pista-E1] trabajador Cursor ──
    from .avisos_origen import AvisoLibre
    from .cursor_api import build_router as cursor_router
    from .cursor_runner import CursorRunner, texto_fin_trabajador
    cursor_runner = CursorRunner(data_directory, worktrees_nt, lambda: cfg.plan_cwds, spawn=spawn,
                                 emit=emit_all, avisar=lambda t, b: tnotify(t, b, "cursor-fin"))
    app.state.cursor_runner = cursor_runner
    aviso_libre = AvisoLibre(lambda body: mensajes.execute(body), lambda: hub.board, spawn)
    hub.observers.append(aviso_libre.al_tablero)
    from .copia_aparte import AvisosCopia
    app.state.avisos_copia = AvisosCopia(lambda: tacciones.worktrees.todas() if tacciones.worktrees else [],
                                         lambda: hub.board, aviso_libre.encolar, spawn)
    cursor_runner.al_terminar.append(lambda t: aviso_libre.encolar(t["origen"], texto_fin_trabajador(t))
                                     if t["origen"].get("tipo") == "claude" else None)
    app.router.on_startup.append(cursor_runner.al_arrancar)   # marca interrumpidos
    app.router.on_shutdown.append(cursor_runner.cerrar)

    def telemetria_shutdown() -> None:
        try:
            pedidos_pestana.cortar()
        except Exception:
            log.exception("no pude cortar los pedidos al apagar")
        if telemetria_handler is not None:
            try:
                telemetria_handler.flush()
            except Exception:
                log.exception("no pude volcar la telemetría al apagar")

    app.router.on_shutdown.append(telemetria_shutdown)
    api.include_router(cursor_router(cursor_runner))
    # (fin pista-E1)
    # ── [pista-E2] tareas programadas ──
    import secrets as _secrets
    import time as _time
    from .nueva_tarea import rama_para
    from .programadas import Programadas
    from .programadas_api import build_router as programadas_router
    from .notas_api import build_router as notas_router
    from .registro_app import RegistroApp, build_router as registro_app_router, carpeta_registro_app
    from .telemetria_api import build_router as telemetria_router
    from . import telemetria_resumen
    from .telemetria_resumen import PropuestasStore, ResumenSemanal, metrica_de

    async def lanzar_programada_claude(repo: str, mensaje: str, nombre: str, ident: str) -> dict:
        # Claude programado: Nueva tarea en modo `default` (cada herramienta pide aprobación a Ando); Colmena no aprueba nada.
        ctx = tacc.Ctx(ip="programada", user="colmena", device="tarea programada")
        # La rama sale del texto y se repetiría cada día: fecha y sufijo al azar como hace Cursor.
        rama = f"{rama_para(os.path.basename(repo), mensaje)}-{_time.strftime('%y%m%d')}-{_secrets.token_hex(2)}"
        creado = await tacciones.nueva_tarea(ctx, tacc.NuevaTareaBody(id=ident, repo=repo, tarea=mensaje, nombre=nombre,
                                                                      rama=rama), permiso="default")
        sin_pegar = await pegar_mensajes_nuevos(creado, f"ntm-{ident[:40]}", nombre, origen="programada")
        return {**creado, "pegado": not sin_pegar}

    def pane_abierto(pane_id: str) -> bool:
        return any(a.get("pane_id") == pane_id for a in agentes_del_tablero(hub.board or {}))

    programadas = Programadas(data_directory, lanzar_claude=lanzar_programada_claude,
                              cursor_runner=lambda: getattr(app.state, "cursor_runner", None),
                              plan_cwds=lambda: cfg.plan_cwds, sesion_abierta=pane_abierto,
                              emit=emit_all, avisar=tnotify)
    app.state.programadas = programadas

    async def programadas_startup():
        if not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(programadas.bucle())

    app.router.on_startup.append(programadas_startup)
    api.include_router(programadas_router(programadas, limiter, verify_pin, cfg.pin))
    api.include_router(notas_router(notas, emit_all))
    from .consumo import MedidorBack, VigilanteBack, build_router as consumo_router
    medidor_back = MedidorBack()
    vigilante_back = VigilanteBack(medidor_back)
    app.state.vigilante_back = vigilante_back
    _vigilante_tarea: list = []

    async def vigilante_back_startup():
        _vigilante_tarea.append(asyncio.create_task(vigilante_back.bucle()))

    async def vigilante_back_shutdown():
        for t in _vigilante_tarea:
            t.cancel()
        await asyncio.gather(*_vigilante_tarea, return_exceptions=True)
        _vigilante_tarea.clear()

    app.router.on_startup.append(vigilante_back_startup)
    app.router.on_shutdown.append(vigilante_back_shutdown)
    api.include_router(consumo_router(telemetria, medidor_back, vigilante=vigilante_back))
    api.include_router(registro_app_router(RegistroApp(registro_dir or carpeta_registro_app(os.environ)), telemetria))
    propuestas = PropuestasStore(data_directory / "telemetria" / "propuestas.json",
                                 wall=lambda: datetime.now(timezone.utc))
    app.state.propuestas = propuestas

    def metrica_actual_propuesta(pid: str) -> float | None:
        try:
            e = propuestas.cargar().get(pid)
            with library._lock:
                resumenes = [i for i in library.items.values() if i["kind"] == "resumen"]
            if not e or not resumenes:
                return None
            ultimo = max(resumenes, key=lambda i: i["ts"])
            resumen = json.loads(ultimo["resumen_raw"])["resumen"]
            return metrica_de(resumen, e["regla"], e["clave"])
        except Exception:
            log.debug("metrica_actual_propuesta: falló (se sigue)", exc_info=True)
            return None

    api.include_router(telemetria_router(telemetria, propuestas=propuestas, metrica_actual=metrica_actual_propuesta))

    class _SinVolcado:
        def flush(self) -> None:
            pass

    async def ejecutar_resumen(semana: str) -> None:
        try:
            await telemetria_resumen.generar_resumen(
                directorio=telemetria.directorio, semana=semana, propuestas=propuestas, biblioteca=library,
                push=push, handler=telemetria_handler or _SinVolcado(), telemetria=telemetria,
                ahora=datetime.now().astimezone())
        except Exception:
            log.exception("no pude generar el resumen semanal")

    resumen_semanal = ResumenSemanal(data_directory, lambda: cfg.telemetria_resumen_hora, lambda: cfg.telemetria_resumen_dias,
                                     ejecutar_resumen)
    app.state.resumen_semanal = resumen_semanal
    push.avisos.registrar_kind("resumen")

    def iniciar_resumen() -> None:
        try:
            library.quitar_resumenes_viejos(datetime.now(timezone.utc))
        except Exception:
            log.exception("no pude quitar los resúmenes viejos de la Biblioteca")
        if parse_hora(cfg.telemetria_resumen_hora) and not os.environ.get("ORQ_NO_AUTOINDEX"):
            spawn(resumen_semanal.run())

    inicio_piezas.append(iniciar_resumen)
    # (fin pista-E2)
    api.include_router(mrs_router(mrs, redactor, limiter, verify_pin, cfg.pin))
    api.include_router(entornos_router(cfg, entornos_runner))
    api.include_router(kit_router(**(kit_opts or {})))

    def contexto_pieza(nombre: str) -> piezas_mod.ContextoPieza:
        return piezas_mod.ContextoPieza(api=api, cfg=cfg, data_directory=data_directory, push=push, spawn=spawn,
                                        opciones=(piezas_opts or {}).get(nombre, {}),
                                        inicio=inicio_piezas, cierre=cierre_piezas)

    if piezas is None or piezas:
        piezas_mod.montar_todas(piezas_mod.descubrir(piezas_paquete), contexto_pieza, piezas)
    app.include_router(public)
    app.include_router(api)

    app.include_router(spa_router(dist=dist))
    return app
