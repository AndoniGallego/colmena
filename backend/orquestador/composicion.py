"""Composición del back: arma los servicios de Colmena (quién recibe qué) y los devuelve en un contenedor.

No crea la app ni monta rutas: eso lo hacen `create_app`, `montaje` y `ciclo_vida`. El orden de armado importa:
los observadores del tablero, de los ganchos y de los avisos se llaman en el orden en que se suman, así que cada
parte se arma en el mismo orden de siempre.
"""
import asyncio
import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Callable, Optional

from pydantic import ValidationError

from . import auth
from . import envio_sesion
from . import silencio
from . import telemetria_resumen
from . import terminal_vivo
from . import terminales_acciones as tacc
from . import uploads as uploads_mod
from . import video as video_mod
from . import voz as voz_mod
from .avisos_origen import AvisoLibre, AvisosOrigen
from .ayudantes_cierre import cerrar_pane_ayudante
from .biblioteca import Library
from .board import BoardHub
from .cambios import CambiosService
from .cambios_escritura import auditoria_en_archivo
from .cierre import CierreService
from .cierre_dia import CierreDiaAviso, contenido_cierre_dia, frase_resumen_cierre, ramas_sin_integrar
from .claude_cli import ClaudeTimeout, args_headless, headless_env, modelo_valido, parse_headless, resultado_headless, run_claude
from .colmena_pestana import pedido_desde_comando_bash
from .comando_sesion import ComandoSesionService
from .archivos_sesion import ArchivosSesionService
from .comandos_sesion import ComandosSesionService
from .commit_mensaje import PropuestasCommit
from .config import REPO_ROOT, Config, load_epoch, verify_pin
from .consumo import MedidorBack, VigilanteBack
from .copia_aparte import AvisosCopia
from .origenes_pedidos import AvisoHija, OrigenesPedidos
from .copiloto import PuenteCopiloto, relacionada
from .cursor_runner import CursorRunner, texto_fin
from .despertadores import SIN_TABLERO, Despertadores, FiltroStop
from .dialogos import PUSH_TEXTS, DialogService
from .digest import DigestService
from .dominio import TraspasoError
from .enchufe import NoDisponible, crear_terminales, sesion_propia
from .engram import ESCRITURA, ORDENAR, EngramCliente, argv_docker_guardar, argv_docker_ordenar, argv_inventario
from .engram_orden import OrdenMemorias
from .entornos import docker_bin as entornos_docker_bin
from .entornos_vigia import VigiaEntornos
from .estado_sesiones import EstadoSesiones, agentes_del_tablero
from .fondo import FondoService
from .ganchos import ajustes as ganchos_ajustes
from .ganchos.enrutador import Enrutador
from .guardado import GuardadoService
from .guardian.lanzador import CARPETA_COPILOTO, CARPETA_GUIA, _CONTENEDOR_RE, ConfigInvalida, ajustes_de, rutas_protegidas
from .guia import GuiaStore
from .guia_puente import PuenteGuia
from .hook_andokit import DetectorHookAndokit
from .ias_config import IasConfig
from .indice import IndiceService
from .internas import predicado_de_carpetas
from .ir_a_pc import IrAPc
from .limpieza import LimpiezaService
from .locks import PaneLocks
from .mcp_ops import OpsAcciones, OpsCommit, OpsLectura, buscador_memoria_trabajo
from .memoria import MemoriaService
from .mensaje import MAX_TEXT, MensajeBody, MensajeService
from .mrs import GitlabError, MrsService, ajustes_desde_config, parse_ref
from .mrs_api import Redactor
from .mrs_auto import EnvioAutomatico
from .mudanza import MudanzaService, MudanzaStore, pid_vivo_proc, remapear_en
from .notas import NotasStore
from .atajos_pc import AtajosPcStore
from .navegador_pc import NavegadorStore, guardar_captura
from .nudo import NudoStore
from .nueva_tarea import Worktrees, cabeza_de, rama_para
from .nueva_terminal import validar_carpeta
from .papelera_git import Papelera
from .pedidos_pestana import PedidosPestanaStore
from .pedidos_sesion import PedidosSesion
from .permisos import AuditoriaPermisos, PermisosService
from .pregunta_sesion import PreguntaSesionService
from .preparar_copia import ConfianzaPreparar
from .programadas import Programadas
from .pedidos_resueltos import PedidosResueltos
from .push import PushService, agentes_por_pane
from .recarga import RecargaService, sesiones_desde_board
from .registro_app import RegistroApp, carpeta_registro_app
from .replies import ReplyTracker
from .reunion import ReunionStore, ajustes_reunion
from .reunion_detector import Detector
from .textos import Textos
from .sesiones_viejas import SesionesViejas
from .sombra import Sombra
from .state import StateStore
from .statusline import ctx_dir
from .subagentes import ConteoSubagentes, SubagentService
from .tareas import vigilar
from .telemetria import Telemetria
from .telemetria_cierres import SeguidorCierres
from .telemetria_eventos import campos_pedido
from .telemetria_respuesta import SeguidorRespuestas
from .telemetria_resumen import PropuestasStore, ResumenSemanal, metrica_de
from .terminales import Terminales
from .trabas import Umbrales as UmbralesTrabas
from .trabas_vigia import VigiaTrabas
from .transcript import TranscriptService
from .traspaso import TraspasoService
from .uso import UsoStore
from .uso_claude import ClaudeUso, nombres_herdr, project_key
from .vigilancia import VigilanciaPipelines, es_comando_de_push

log = logging.getLogger(__name__)
_MEMORIA_TRABAJO_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,63}$")
REUNION_ACTIVA = frozenset({"escuchando", "pausada", "sin_pc", "llena", "terminando"})
REPOS_REUNION_MAX = 60
DEV_ESCANEO_MAX = 200

# Lo que queda colgado de app.state: los routers y los tests lo leen de ahí.
ESTADO_APP = (
    "cupos_vivo", "library", "notas", "telemetria", "telemetria_handler", "locks", "terminales", "dialogos",
    "secret", "hub", "state", "limpieza", "guardado", "memoria", "orden_memorias", "mrs", "envio_auto", "enchufe",
    "sombra", "estados", "uso_claude", "recarga", "nudo", "navegador_pc", "atajos_pc", "permisos", "mudanzas", "ir_a_pc", "epoch", "tacciones",
    "comando_sesion", "pedidos_pestana", "mensajes", "pregunta_sesion", "reunion", "reunion_tareas", "guia",
    "puente_guia", "despertadores", "pedir_sesion_mr", "vigilancia", "agendar_programada_unica", "vigia_trabas",
    "pedidos_sesion", "pestana_desde_bash", "vigilar_si_empujo", "mcp_ops", "cursor_runner", "avisos_copia",
    "programadas", "ias", "textos", "vigilante_back", "propuestas", "resumen_semanal", "origenes_pedidos", "aviso_hija", "archivos_sesion", "comandos_sesion",
)


class Servicios(SimpleNamespace):
    """Contenedor con todo lo que arma `armar_servicios`; los routers y el ciclo de vida toman de acá."""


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


def orden_memorias(cfg, memoria: MemoriaService, data_directory: Path, textos=None) -> OrdenMemorias:
    """Ordenar Engram desde Ajustes: herramientas de escritura aparte y Claude sin herramientas ni sesión guardada."""
    workdir = data_directory / "engram-orden"

    def cliente() -> Optional[EngramCliente]:
        docker, cont, proj = memoria._engram_params()
        if not docker or not cont or not proj:
            return None
        return EngramCliente(argv_docker_ordenar(docker, cont, proj), timeout=60.0, permitidas=ORDENAR)

    def inventario() -> dict:
        docker, cont, proj = memoria._engram_params()
        if not docker or not cont or not proj:
            raise OSError("Engram no está configurado")
        r = subprocess.run(argv_inventario(docker, cont, proj), capture_output=True, timeout=30, check=False)
        if r.returncode != 0:
            raise OSError("Engram no respondió")
        return json.loads(r.stdout)

    async def claude(prompt: str) -> Optional[str]:
        binary = cfg.claude_bin or shutil.which("claude") or "claude"
        modelo = (textos.modelo_claude("memorias") if textos is not None else "") or \
            (cfg.dios_modelo if modelo_valido(cfg.dios_modelo) else "sonnet")
        tope = cfg.dios_tope_mensaje_usd if isinstance(cfg.dios_tope_mensaje_usd, (int, float)) else 0
        workdir.mkdir(parents=True, exist_ok=True)
        try:
            rc, out, _ = await run_claude([*args_headless(binary, modelo, float(tope)), "--no-session-persistence"],
                                          prompt.encode(), str(workdir), headless_env())
        except (FileNotFoundError, ClaudeTimeout):
            return None
        return resultado_headless(rc, parse_headless(out))

    proyecto = memoria._engram_params()[2]
    return OrdenMemorias(proyecto, cliente, inventario, data_directory / "engram-respaldos", claude=claude,
                         habilitada=lambda: memoria.habilitada, textos=textos)


def carpetas_internas(data_directory: Path, carpeta_copiloto: Path, carpeta_guia: Path) -> tuple[str, ...]:
    """Carpetas de sesiones que no son trabajo de Ando: detector, Copiloto y guía (fuera del uso y de las viejas)."""
    return (project_key(data_directory / "context"), project_key(data_directory / "mrs-claude"),
            project_key(data_directory / "reunion-claude"), project_key(carpeta_copiloto),
            project_key(carpeta_guia))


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


def armar_servicios(cfg: Config, secret: bytes, state: StateStore, *, app_state, hub: Optional[BoardHub],
                    digests: Optional[DigestService], handoffs_dir: Path, uploads_dir: Path,
                    push: Optional[PushService], env_pane_id: Optional[str], dialog_sleep,
                    library: Optional[Library], voz: Optional[voz_mod.VozService], memoria: Optional[MemoriaService],
                    mrs: Optional[MrsService], redactor: Optional[Redactor], enchufe,
                    reunion_opts: Optional[dict], telemetria: Optional[Telemetria], telemetria_handler,
                    registro_dir: Optional[Path], video: Optional[video_mod.VideoService] = None) -> Servicios:
    """Arma todos los servicios en el orden de siempre. `app_state` es el app.state de la app: lo leen, al
    momento de usarse, las piezas que los tests pueden reemplazar (abrir_vivo, avisos_copia, cursor_runner)."""
    s = Servicios(cfg=cfg, secret=secret, state=state, app_state=app_state, handoffs_dir=handoffs_dir,
                  uploads_dir=uploads_dir, dialog_sleep=dialog_sleep, telemetria_handler=telemetria_handler,
                  inicio_piezas=[], cierre_piezas=[])
    _nucleo(s, hub=hub, digests=digests, enchufe=enchufe, env_pane_id=env_pane_id, telemetria=telemetria,
            reunion_opts=reunion_opts, memoria=memoria, library=library)
    _avisos_y_estados(s, voz=voz, push=push)
    s.video = video or video_mod.VideoService(s.uploads_dir, s.voz)
    _recarga(s)
    _permisos(s)
    s.ias = IasConfig(s.data_directory)
    s.textos = Textos(s.ias, s.data_directory / "ias-texto")
    _mudanzas_mrs_y_cambios(s, mrs=mrs, redactor=redactor)
    _terminales(s)
    _reunion_y_guia(s)
    _despertadores(s)
    _cierre_dia_y_vigias(s)
    _ganchos_y_mcp(s)
    _cursor(s)
    _programadas_y_telemetria(s, registro_dir=registro_dir)
    return s


def publicar_estado(app_state, s: Servicios) -> None:
    for nombre in ESTADO_APP:
        setattr(app_state, nombre, getattr(s, nombre))


def _nucleo(s: Servicios, *, hub, digests, enchufe, env_pane_id, telemetria, reunion_opts, memoria, library) -> None:
    cfg, state = s.cfg, s.state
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

    def propios() -> set:
        return {p for p in (hub.self_pane_id, env_pane) if p}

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
    terminales = Terminales(enchufe, hub.terminals, propios, writes=lambda: cfg.terminales_escritura is True)
    terminales.interna = hub.interna
    seguidor = SeguidorRespuestas(telemetria.anotar)

    def emit_all(event: str, data: dict) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, (event, data))

    tasks: set = set()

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

    traspasos = TraspasoService(enchufe, state, s.handoffs_dir, locks, cfg.protected_workspaces, propios,
                                lambda event, data: emit_all(event, data), al_escribir=seguidor.escribio_colmena)
    mensajes = MensajeService(enchufe, state, lambda: hub.self_pane_id, s.uploads_dir, locks, cfg.protected_workspaces,
                              propios, al_escribir=seguidor.escribio_colmena)
    pregunta_sesion = PreguntaSesionService(hub.current, digests, mensajes, cfg.protected_workspaces, propios,
                                            lambda: hub.refresh(force=True))
    worktrees_nt = Worktrees(data_directory)
    confianza_preparar = ConfianzaPreparar(data_directory)
    cierres = CierreService(enchufe, state, locks, propios, cfg.protected_workspaces, lambda: hub.refresh(force=True),
                            fondo=fondo, worktrees=worktrees_nt)
    guardado = GuardadoService(cierres, enchufe, locks, call_later=lambda d, fn: asyncio.get_running_loop().call_later(d, fn),
                               emit=lambda event, data: emit_all(event, data), spawn=lambda coro: spawn(coro),
                               al_escribir=seguidor.escribio_colmena)
    limpieza = LimpiezaService(enchufe, hub, propios, cfg.protected_workspaces, data_directory, lambda: cfg.limpieza_dias)
    transcripts = TranscriptService(digests)
    subagentes = SubagentService(digests.projects_dir, digests.find)
    conteo = ConteoSubagentes(subagentes)
    hub.subagentes_trabajando = conteo.trabajando
    hub.subagentes_actualizar = conteo.actualizar
    library = library or Library(cfg, data_directory, s.secret, epoch=lambda: epoch[0], uploads_dir=s.uploads_dir)
    transcripts.library = library
    loop_ref: list = []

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
    uploads_mod.cleanup(s.uploads_dir)

    s.__dict__.update(
        enchufe=enchufe, digests=digests, fondo=fondo, hub=hub, data_directory=data_directory, env_pane=env_pane,
        epoch_ref=epoch, epoch=lambda: epoch[0], telemetria=telemetria, propios=propios, uso=uso,
        reunion_opts=reunion_opts, carpeta_copiloto=carpeta_copiloto, carpeta_guia=carpeta_guia, internas=internas,
        uso_claude=uso_claude, memoria=memoria, locks=locks, terminales=terminales, seguidor=seguidor,
        emit_all=emit_all, spawn=spawn, traspasos=traspasos, mensajes=mensajes, pregunta_sesion=pregunta_sesion,
        worktrees_nt=worktrees_nt, confianza_preparar=confianza_preparar, cierres=cierres, guardado=guardado,
        limpieza=limpieza, transcripts=transcripts, subagentes=subagentes, library=library, loop_ref=loop_ref,
    )


def _avisos_y_estados(s: Servicios, *, voz, push) -> None:
    cfg, state, hub, seguidor, emit_all, spawn = s.cfg, s.state, s.hub, s.seguidor, s.emit_all, s.spawn
    voz = voz or voz_mod.VozService(cfg.voz_habilitada, cfg.voz_modelo, s.data_directory)
    push = push or PushService(
        s.data_directory,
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

    nudo = NudoStore(lambda queue, item: hub._offer(queue, item))
    navegador_pc = NavegadorStore(lambda queue, item: hub._offer(queue, item),
                                  auditar=lambda e: s.tacciones.audit.write(e),
                                  guardar_captura=lambda img: guardar_captura(s.data_directory, img))
    atajos_pc = AtajosPcStore(lambda queue, item: hub._offer(queue, item), emit_all, s.data_directory / "atajos-pc.json")
    notas = NotasStore(s.data_directory)

    pedidos_pestana = PedidosPestanaStore()
    pedidos_pestana.on_change(lambda pid, estado: emit_all("pedido_pestana", {"id": pid, "estado": estado}))
    avisos_origen = AvisosOrigen(lambda body: s.mensajes.execute(body), lambda: hub.board, spawn)
    pedidos_pestana.on_descarte(avisos_origen.al_descarte)

    def telemetria_pedido(item, origen, estado, motivo) -> None:
        try:
            s.telemetria.anotar("pedido", **campos_pedido(item, origen, estado, motivo, pedidos_pestana.wall()))
        except Exception:
            log.debug("telemetria_pedido: falló (se sigue)", exc_info=True)
            pass

    pedidos_pestana.on_final(telemetria_pedido)
    hub.observers.append(avisos_origen.al_tablero)

    push.leidos_listeners.append(lambda tags: emit_all("avisos_leidos", {"tags": tags}))

    hub.observers.append(s.guardado.on_board)
    hub.replies = ReplyTracker(state)
    limiter = auth.LoginLimiter()
    dialogos = DialogService(s.enchufe, state, s.locks, s.transcripts, s.propios,
                             limiter, cfg.pin, verify_pin, lambda: hub.refresh(force=True), sleep=s.dialog_sleep)
    push.describe_blocked = dialogos.push_text
    estados = EstadoSesiones(hook_instalado=DetectorHookAndokit())
    if hasattr(s.enchufe, "conectar_estados"):
        s.enchufe.conectar_estados(estados)
    hub.estados = estados
    estados.al_cierre_diferido = hub.reaplicar
    s.mensajes.al_frenar = estados.interrumpir
    hub.fuente = lambda: ganchos_ajustes.fuente_estado(cfg)
    push.prompt_es_aviso = lambda pane: getattr(estados.estado_de(pane), "es_aviso", None)
    pedidos_resueltos = PedidosResueltos(s.data_directory)
    pedidos_pestana.on_final(pedidos_resueltos.al_final)
    pedidos_resueltos.on_change(lambda pid, estado: emit_all("pedidos_resueltos", {"id": pid}))

    s.__dict__.update(voz=voz, push=push, nudo=nudo, navegador_pc=navegador_pc, atajos_pc=atajos_pc, notas=notas, pedidos_pestana=pedidos_pestana,
                      avisos_origen=avisos_origen, limiter=limiter, dialogos=dialogos, estados=estados,
                      pedidos_resueltos=pedidos_resueltos)


def _recarga(s: Servicios) -> None:
    hub = s.hub
    recarga = RecargaService(
        sesiones=lambda: sesiones_desde_board(hub.board),
        mandar=s.enchufe.mandar_prompt,
        al_escribir=s.seguidor.escribio_colmena,
        marcar_silencio=silencio.marcar,
        self_pane=lambda: hub.self_pane_id,
        protected_panes=s.propios,
    )

    def _recarga_al_estado(pane_id: str, _evento: str) -> None:
        s.spawn(recarga.al_cambio(pane_id))

    def _recarga_al_board(_previous, _board) -> None:
        s.spawn(recarga.al_cambio(None))

    s.estados.observadores.append(_recarga_al_estado)
    hub.observers.append(_recarga_al_board)
    s.recarga = recarga


def _permisos(s: Servicios) -> None:
    cfg, state, hub, push = s.cfg, s.state, s.hub, s.push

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
        AuditoriaPermisos(s.data_directory / "permisos.jsonl"),
        s.locks,
        espera=lambda: ganchos_ajustes.permisos_espera(cfg),
        desde_app=lambda: ganchos_ajustes.desde_app_efectivo(cfg, state.permisos_desde_app()),
        avisar=avisar_pedido,
        al_cambiar=lambda: None,
        estado_pane=estado_pane,
        al_decidir=s.seguidor.al_permiso,
    )

    def permisos_broadcast() -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("permisos", {"pedidos": permisos.listar()}))

    permisos.al_cambiar = permisos_broadcast
    s.dialogos.permisos = permisos

    permisos_observer_tasks: set = set()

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
            permisos_observer_tasks.add(tarea)
            tarea.add_done_callback(permisos_observer_tasks.discard)
            vigilar(tarea, getattr(coro, "__qualname__", None) or repr(coro))

    hub.observers.append(permisos_observer)

    def nombre_sesion_permiso(pane_id: str, session_id: str) -> tuple[str, str]:
        board = hub.board
        if board:
            nombres = nombres_herdr(board)
            for agent in agentes_del_tablero(board):
                if agent.get("pane_id") == pane_id and agent.get("session_id") == session_id:
                    nom = nombres.get(session_id) or agent.get("label") or pane_id
                    return nom, pane_id
        return pane_id, pane_id

    s.__dict__.update(permisos=permisos, permisos_observer_tasks=permisos_observer_tasks,
                      nombre_sesion_permiso=nombre_sesion_permiso)


def _mudanzas_mrs_y_cambios(s: Servicios, *, mrs, redactor) -> None:
    cfg, hub, push, data_directory = s.cfg, s.hub, s.push, s.data_directory
    mudanzas = _armar_mudanzas(s.enchufe, s.cierres, s.locks, data_directory, s.estados, s.digests, push, s.permisos,
                               s.emit_all, s.spawn, hub)
    if mrs is None:
        mrs = MrsService(data_directory, ajustes=ajustes_desde_config(cfg))
    mrs.board = lambda: hub.board
    mrs.presente = push.presencia.present
    envio_auto = EnvioAutomatico(mrs, avisar_mr=lambda t, c, ref: push.dispatch_mr(t, c, ref))
    mrs.avisar = envio_auto.manejar
    mrs.find_transcript = s.digests.find

    async def mrs_enviar(pane_id: str, texto: str, ident: str) -> None:
        try:
            await s.mensajes.execute(MensajeBody(id=ident, pane_id=pane_id, texto=texto, origen="pedido-mr", destino="MR"))
        except TraspasoError as exc:
            raise GitlabError(exc.status, exc.detail)

    mrs.enviar = mrs_enviar
    redactor = redactor or Redactor(cfg, s.uso, data_directory, data_directory / "mrs-claude", textos=s.textos)
    cambios_svc = CambiosService(bases_get=s.state.base_cambios)

    def _repo_permitido(top: str) -> bool:
        try:
            return validar_carpeta(top, cfg.plan_cwds_con_self()) == top
        except TraspasoError:
            return False

    indice_svc = IndiceService(auditoria=auditoria_en_archivo(data_directory / "git-escritura.log"),
                               papelera=Papelera(data_directory / "papelera"), permitida=_repo_permitido)
    propuestas_commit = PropuestasCommit()

    def mrs_broadcast(version: int) -> None:
        for queue in list(hub.subscribers):
            hub._offer(queue, ("mrs", {"version": version}))

    mrs.listeners.append(mrs_broadcast)
    sombra = Sombra(data_directory)
    hub.sombra = sombra
    cupos_vivo = terminal_vivo.Cupos()
    orden = orden_memorias(cfg, s.memoria, data_directory, s.textos)
    # El tablero no escanea transcripts: lee lo último y el loop del ciclo de vida los escanea.
    hub.uso_hoy = lambda: s.uso_claude.por_sesion_hoy(escanear=False)

    async def mrs_enviar_origen(pane_id: str, texto: str, ident: str, origen: str) -> None:
        try:
            destino = {"mr-job": "MR job", "mr-hilo": "MR hilo", "mr-conflicto": "MR conflicto"}.get(origen, "MR")
            await envio_sesion.mandar(s.mensajes, pane_id=pane_id, texto=texto, origen=origen, ident=ident,
                                      destino=destino)
        except TraspasoError as exc:
            raise GitlabError(exc.status, exc.detail)
        except ValidationError:
            raise GitlabError(400, "El mensaje no es válido")

    mrs.enviar_origen = mrs_enviar_origen

    s.__dict__.update(mudanzas=mudanzas, mrs=mrs, envio_auto=envio_auto, redactor=redactor, cambios_svc=cambios_svc,
                      indice_svc=indice_svc, propuestas_commit=propuestas_commit, sombra=sombra,
                      cupos_vivo=cupos_vivo, orden_memorias=orden, ir_a_pc=IrAPc())


def _terminales(s: Servicios) -> None:
    cfg, hub, enchufe, app_state = s.cfg, s.hub, s.enchufe, s.app_state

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

    async def abrir_vivo(sid: str):
        fn = getattr(app_state, "abrir_vivo", None)
        if fn is not None:
            return await fn(sid)
        return await _abrir_vivo_default(sid)

    async def tnotify(title: str, body: str, tag: str, pane_id: str = "") -> None:
        await asyncio.wait_for(s.push.dispatch_terminal(title, body, tag, pane_id), 3)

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
        excluir_carpetas=s.internas,
        abiertas=sesiones_abiertas,
    )

    tacciones = tacc.TerminalActions(s.terminales, enchufe, s.locks, tacc.Audit(s.data_directory),
                                     escritura, tnotify,
                                     tacc.rapidos_validos(cfg.terminales_comandos_rapidos),
                                     limiter=s.limiter, verify=verify_pin, pin=cfg.pin,
                                     plan_cwds=lambda: cfg.plan_cwds,
                                     sesiones_viejas=viejas, estados=s.estados,
                                     worktrees=s.worktrees_nt, cierres=s.cierres,
                                     fijados=lambda: hub.pinned,
                                     confianza=s.confianza_preparar, preparar=lambda: cfg.preparar,
                                     puertos_colmena=lambda: frozenset({cfg.port, cfg.viewer_port}),
                                     cwd_de_pane=lambda pane: next(
                                         ((a["cwd"], a.get("title") or pane, a.get("session_id") or "")
                                          for a in agentes_del_tablero(hub.board or {})
                                          if a.get("pane_id") == pane and a.get("cwd")), None))
    comando_sesion = ComandoSesionService(lambda: hub.refresh(force=True), s.digests, enchufe, s.locks, tacciones.audit,
                                          tacciones.limit, escritura, tnotify, s.propios,
                                          protected_workspaces=cfg.protected_workspaces,
                                          anotar=s.telemetria.anotar,
                                          check_ventana=tacciones._check_ventana,
                                          usar_ventana=tacciones.ventana.usar)
    s.pedidos_pestana.on_registro(lambda e: tacciones.audit.write({
        "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"), "accion": "pedido_pestana",
        "pedido_accion": e["pedido_accion"], "via": e["via"], "pane_id": e["pane_id"],
        "session_id": e["session_id"], "ok": e["resultado"] == "creado",
        "error": "" if e["resultado"] == "creado" else e["resultado"]}))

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
                await s.mensajes.execute(cuerpo)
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

    async def tablero_reciente():
        return hub.board or await hub.refresh()

    archivos_sesion = ArchivosSesionService(tablero_reciente, s.propios, protected_workspaces=cfg.protected_workspaces)
    comandos_sesion = ComandosSesionService(tablero_reciente, tacciones.audit, s.propios,
                                            protected_workspaces=cfg.protected_workspaces)
    s.__dict__.update(vivo_habilitado=vivo_habilitado, abrir_vivo=abrir_vivo, tnotify=tnotify, escritura=escritura,
                      tacciones=tacciones, comando_sesion=comando_sesion, archivos_sesion=archivos_sesion, comandos_sesion=comandos_sesion,
                      pegar_mensajes_nuevos=pegar_mensajes_nuevos)


def _reunion_y_guia(s: Servicios) -> None:
    cfg, hub, nudo, reunion_opts, data_directory = s.cfg, s.hub, s.nudo, s.reunion_opts, s.data_directory
    tacciones, terminales, cierres = s.tacciones, s.terminales, s.cierres
    carpeta_copiloto, carpeta_guia = s.carpeta_copiloto, s.carpeta_guia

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
        """Cierra el espacio del ayudante (o su pestaña, si hay otras), solo si ese pane es lo único que hay."""
        await cerrar_pane_ayudante(terminales, cierres, pane_id, "Copiloto")

    detector_reu = Detector(cfg, s.uso, data_directory / "reunion-claude", ajustes_reu, runner=reunion_opts.get("runner"),
                         textos=s.textos)
    puente_reu = PuenteCopiloto(tacciones, s.pegar_mensajes_nuevos, s.mensajes, ctx=lambda: ctx_reunion[0],
                                carpeta=carpeta_copiloto, home=Path.home(), extra=[], cerrar_pane=cerrar_pane_copiloto,
                                protegidos=protegidos_copiloto, transcripts=cfg.projects_dir(),
                                regla=reunion_opts.get("regla", REPO_ROOT / "kit" / "reglas" / "copiloto" / "copiloto.md"))
    reunion = ReunionStore(
        emitir=s.emit_all,
        programar=reunion_opts.get("programar") or (lambda d, fn: asyncio.get_running_loop().call_later(d, fn)),
        lanzar=lanzar_reunion, clock=time.time, detector=detector_reu, puente=puente_reu,
        biblioteca=SimpleNamespace(guardar=s.library.agregar_reunion), journal_dir=data_directory / "reuniones",
        ajustes=ajustes_reu, registrar_foto=nudo.registrar_foto, notas=s.notas,
        guardar_memoria=reunion_opts.get("guardar_memoria") or guardador_memoria_trabajo(cfg))
    s.estados.al_stop.append(reunion.al_stop)

    # ---- guía por atajo
    puente_guia = PuenteGuia(tacciones, s.pegar_mensajes_nuevos, s.mensajes,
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
        registrar_foto=nudo.registrar_foto, soltar_nudo=soltar_nudo_guia, anotar=s.telemetria.anotar)
    nudo.es_guia = guia.es_guia
    nudo.al_dibujo_guia = guia.al_senalar
    s.estados.al_stop.append(guia.al_stop)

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

    s.__dict__.update(reunion_tareas=reunion_tareas, lanzar_reunion=lanzar_reunion, ctx_reunion=ctx_reunion,
                      puente_reu=puente_reu, reunion=reunion, puente_guia=puente_guia, guia=guia,
                      repos_reunion=repos_reunion)


def _despertadores(s: Servicios) -> None:
    """Despertadores (mensajes de una sola vez que sobreviven al reinicio) y vigilancia de pipelines (solo lee
    GitLab; al fallar pide un refresco y la novedad la arma el vigía de MRs)."""
    cfg, hub, mrs, envio_auto, tacciones = s.cfg, s.hub, s.mrs, s.envio_auto, s.tacciones
    ws_protegidos = {w.strip().casefold() for w in (cfg.protected_workspaces or [])}

    def agente_del_board(pane_id: str) -> Optional[tuple[str, dict]]:
        for ws in (hub.board or {}).get("workspaces", []):
            for tab in ws.get("tabs", []):
                for agent in tab.get("agents", []):
                    if agent.get("pane_id") == pane_id:
                        return ws.get("label") or agent.get("title") or pane_id, agent
        return None

    def _estado_para_despertar(pane_id: str) -> Optional[str]:
        if hub.board is None:  # recién arrancado: sin el primer snapshot no se sabe si la sesión está
            return SIN_TABLERO
        hallado = agente_del_board(pane_id)
        return None if hallado is None else (hallado[1].get("status") or "unknown")

    def _destino_prohibido(pane_id: str) -> Optional[str]:
        if pane_id in s.propios():
            return "No se le puede programar un despertador al orquestador."
        for ws in (hub.board or {}).get("workspaces", []):
            if (ws.get("label") or "").strip().casefold() not in ws_protegidos:
                continue
            if any(a.get("pane_id") == pane_id for tab in ws.get("tabs", []) for a in tab.get("agents", [])):
                return "Esa sesión está en el workspace protegido: no se le programan despertadores."
        return None

    async def _mandar_despertador(pane_id: str, texto: str, ident: str) -> None:
        hallado = agente_del_board(pane_id)
        await s.mensajes.execute(MensajeBody(id=ident[:64], pane_id=pane_id, texto=texto[:MAX_TEXT], origen="programada",
                                             destino=hallado[0] if hallado else pane_id))

    async def _avisar_despertador(titulo: str, cuerpo: str, pane_id: str) -> None:
        await s.tnotify(titulo, cuerpo, f"dsp-{pane_id}", pane_id)

    despertadores = Despertadores(s.data_directory, mandar=_mandar_despertador, estado_de=_estado_para_despertar,
                                  avisar=_avisar_despertador, emit=lambda: s.emit_all("despertadores", {}),
                                  destino_prohibido=_destino_prohibido)
    filtro_stop = FiltroStop(s.estados)

    vigilancia = VigilanciaPipelines(mrs, al_terminar=despertadores.pipeline_termino)

    async def pedir_sesion_mr(ref: str, mensaje: str) -> Optional[str]:
        """Sin sesión para un MR propio: pedido «Abrir sesión en la rama» en el clon local del repo. Sin push propio:
        el aviso del MR (con su sufijo) ya avisa. None si no hay clon local."""
        pid, iid = parse_ref(ref) or (0, 0)
        item = mrs.item(pid, iid)
        if not item or not item.get("rama"):
            return None
        proyecto = str(item.get("repo") or "").lower()
        candidatos = [r["path"] for r in await mrs.repos() if str(r.get("proyecto") or "").lower() == proyecto]
        if not candidatos:
            return None
        permitidas = [r for r in tacciones.plan_cwds() if r not in tacciones.worktrees.rutas()]
        validos = []
        for c in candidatos:
            try:
                validos.append(validar_carpeta(c, permitidas))
            except TraspasoError:
                continue
        if not validos:
            return None
        carpeta = next((c for c in validos if os.path.isdir(os.path.join(c, ".git"))), validos[0])
        datos = {"ref": item["ref"], "repo": carpeta, "rama": item["rama"], "repo_corto": item.get("repo_corto") or ""}
        pedido, _motivo = s.pedidos_pestana.crear(carpeta, mensaje, f"{datos['repo_corto']} !{iid}",
                                                  {"pane_id": "", "nombre": "Colmena", "session_id": ""},
                                                  accion="mr_sesion", mr_sesion=datos, via="colmena")
        return pedido["id"] if pedido else None

    envio_auto.pedir_sesion = pedir_sesion_mr

    def _despertadores_al_estado(pane_id: str, evento: str) -> None:
        if filtro_stop.es_fin_de_turno(pane_id, evento):
            s.spawn(despertadores.al_stop(pane_id))
            hallado = agente_del_board(pane_id)
            sid = hallado[1].get("session_id") if hallado else None
            if sid and envio_auto.pendientes_de(sid):
                s.spawn(envio_auto.al_stop(sid))

    s.estados.observadores.append(_despertadores_al_estado)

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

    s.__dict__.update(agente_del_board=agente_del_board, despertadores=despertadores, vigilancia=vigilancia,
                      pedir_sesion_mr=pedir_sesion_mr, agendar_programada_unica=agendar_programada_unica)


def _cierre_dia_y_vigias(s: Servicios) -> None:
    cfg, hub, push, state, estados = s.cfg, s.hub, s.push, s.state, s.estados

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

    cierre_aviso = CierreDiaAviso(s.data_directory, lambda: cfg.cierre_hora, lambda: cfg.cierre_dias, enviar_cierre_dia)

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
        return any(i.get("estado") == "trabajando" for i in (s.subagentes.listar(sid, completo=False) or []))

    async def _avisar_traba(sesion: dict, traba) -> None:
        await push.dispatch_traba(sesion["title"], traba.detalle, sesion["session_id"], sesion["pane_id"])
        aviso_hija = getattr(s, "aviso_hija", None)
        if aviso_hija is not None:
            aviso_hija.al_traba(sesion["pane_id"], traba.detalle)

    vigia_trabas = VigiaTrabas(
        sesiones=_sesiones_para_trabas,
        ruta=s.digests.find,
        fondo=s.fondo.for_session,
        subagentes_activos=_subagentes_activos,
        avisar=_avisar_traba,
        silenciada=lambda sid: sid in state.silenciadas(),
        al_cambiar=lambda: hub.reaplicar(),
        al_traba=lambda ev: s.telemetria.anotar("traba", **ev),
        umbrales=UmbralesTrabas.de_dict(cfg.trabas),
    )
    hub.trabas = vigia_trabas.traba_de

    s.__dict__.update(enviar_cierre_dia=enviar_cierre_dia, cierre_aviso=cierre_aviso, vigia_entornos=vigia_entornos,
                      vigia_trabas=vigia_trabas)


def _ganchos_y_mcp(s: Servicios) -> None:
    """Lo que hacen los ganchos de Claude al llegar (marcas de pestaña, push, trabas, cierres) y las operaciones
    del MCP. Los canales (sockets) se abren y cierran en el ciclo de vida."""
    hub, tacciones, app_state = s.hub, s.tacciones, s.app_state

    def _cabeza_de_pane(pane: str, carpeta: str) -> dict:
        sesion = tacciones.cwd_de_pane(pane)
        if not sesion:
            raise TraspasoError(400, "No encuentro esa sesión")
        return {**cabeza_de(sesion[0], carpeta), "nombre": sesion[1]}

    pedidos_sesion = PedidosSesion(s.pedidos_pestana, lambda: hub.board, s.cfg, s.push, s.spawn, s.cierres,
                                   cabeza_de_pane=_cabeza_de_pane, obrera=lambda: s.ias.de("obrera"))
    pedidos_sesion.despertadores = s.despertadores

    def pestana_desde_bash(msg, pane: str | None) -> None:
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
        nombre, donde = s.nombre_sesion_permiso(pane, sid)
        pedidos_sesion.desde_marca(payload, pane, sid, nombre)

    def vigilar_si_empujo(msg) -> None:
        datos = msg.datos if isinstance(msg.datos, dict) else {}
        entrada = datos.get("tool_input")
        if datos.get("tool_name") == "Bash" and isinstance(entrada, dict) and msg.ids.claude \
                and es_comando_de_push(entrada.get("command")):
            s.vigilancia.vigilar_sesion(msg.ids.claude)

    def _post_tool_use(msg, pane: str | None) -> None:
        pestana_desde_bash(msg, pane)
        vigilar_si_empujo(msg)

    def _al_evento_trabas(msg, pane: str | None) -> None:
        sid = msg.ids.claude
        if not sid:
            return
        if msg.evento == "UserPromptSubmit":
            s.seguidor.al_prompt(sid, pane)
            s.vigia_trabas.rearmar(sid)
        else:
            s.spawn(s.vigia_trabas.revisar(sid))

    seguidor_cierres = SeguidorCierres(s.telemetria.anotar)

    def _al_stop(msg) -> None:
        seguidor_cierres.al_stop(msg)
        avisos_copia = getattr(app_state, "avisos_copia", None)
        if avisos_copia is not None:
            avisos_copia.al_stop(msg)

    enrutador = Enrutador(s.estados, s.permisos, hub, post_tool_use=_post_tool_use, al_evento=_al_evento_trabas,
                          al_stop=_al_stop)

    async def tablero_mcp() -> list[dict]:
        """Sesiones de Claude para el MCP. Solo las del guardián traen `pid_claude`: las de herdr no se
        identifican por el canal y siguen pidiendo por la marca."""
        tab = await s.enchufe.tablero()
        espacios = {e.id: e.nombre for e in tab.espacios}
        filas = []
        for ses in tab.sesiones:
            if ses.programa != "claude":
                continue
            nombre, _ = s.nombre_sesion_permiso(ses.id, ses.claude_session_id or "")
            filas.append({"id": ses.id, "nombre": nombre, "estado": ses.estado, "claude_session_id": ses.claude_session_id,
                          "pid_claude": ses.pid_claude, "modo": ses.modo, "cwd": ses.cwd,
                          "tarjeta": espacios.get(ses.espacio_id, "")})
        return filas

    ops_lectura = OpsLectura(tablero_mcp, s.digests.find, s.pedidos_pestana, buscador_memoria_trabajo(s.cfg),
                             es_interna=hub.interna)
    ops_acciones = OpsAcciones(pedidos_sesion, s.pedidos_pestana, tablero_mcp,
                              runner=lambda: getattr(s, "cursor_runner", None), ias=lambda: s.ias)
    mcp_ops = {**ops_lectura.handlers(), **ops_acciones.handlers(), **OpsCommit(s.propuestas_commit).handlers()}

    s.__dict__.update(pedidos_sesion=pedidos_sesion, pestana_desde_bash=pestana_desde_bash,
                      vigilar_si_empujo=vigilar_si_empujo, enrutador=enrutador, tablero_mcp=tablero_mcp,
                      mcp_ops=mcp_ops)


def _cursor(s: Servicios) -> None:
    hub, tacciones = s.hub, s.tacciones
    cursor_runner = CursorRunner(s.data_directory, s.worktrees_nt, lambda: s.cfg.plan_cwds, spawn=s.spawn,
                                 emit=s.emit_all, avisar=lambda t, b: s.tnotify(t, b, "cursor-fin"),
                                 contexto=lambda ia: s.ias.contexto(ia))
    aviso_libre = AvisoLibre(lambda body: s.mensajes.execute(body), lambda: hub.board, s.spawn)
    hub.observers.append(aviso_libre.al_tablero)
    aviso_libre.al_entregar = s.push.marcar_aviso_colmena
    s.estados.observadores.append(s.push.al_evento_estado)
    origenes_pedidos = OrigenesPedidos(s.data_directory)
    hub.origen_de = origenes_pedidos.origen_de
    hub.panes_vistos = origenes_pedidos.observar_tablero
    aviso_hija = AvisoHija(origenes_pedidos, aviso_libre.encolar_aunque_pregunte, FiltroStop(s.estados))
    s.estados.al_stop.append(aviso_hija.al_mensaje)
    s.estados.observadores.append(aviso_hija.al_estado)
    avisos_copia = AvisosCopia(lambda: tacciones.worktrees.todas() if tacciones.worktrees else [],
                               lambda: hub.board, aviso_libre.encolar, s.spawn, excluir=aviso_hija.registrada)
    cursor_runner.al_terminar.append(lambda t: aviso_libre.encolar(t["origen"], texto_fin(t))
                                     if t["origen"].get("tipo") == "claude" else None)
    s.__dict__.update(cursor_runner=cursor_runner, aviso_libre=aviso_libre, avisos_copia=avisos_copia,
                      origenes_pedidos=origenes_pedidos, aviso_hija=aviso_hija)


def _programadas_y_telemetria(s: Servicios, *, registro_dir) -> None:
    cfg, app_state, library, telemetria, data_directory = s.cfg, s.app_state, s.library, s.telemetria, s.data_directory

    async def lanzar_programada_claude(repo: str, mensaje: str, nombre: str, ident: str) -> dict:
        # Claude programado: Nueva tarea en modo `default` (cada herramienta pide aprobación a Ando); Colmena no aprueba nada.
        ctx = tacc.Ctx(ip="programada", user="colmena", device="tarea programada")
        # La rama sale del texto y se repetiría cada día: fecha y sufijo al azar como hace Cursor.
        rama = f"{rama_para(os.path.basename(repo), mensaje)}-{time.strftime('%y%m%d')}-{secrets.token_hex(2)}"
        creado = await s.tacciones.nueva_tarea(ctx, tacc.NuevaTareaBody(id=ident, repo=repo, tarea=mensaje, nombre=nombre,
                                                                        rama=rama), permiso="default")
        sin_pegar = await s.pegar_mensajes_nuevos(creado, f"ntm-{ident[:40]}", nombre, origen="programada")
        return {**creado, "pegado": not sin_pegar}

    def pane_abierto(pane_id: str) -> bool:
        return any(a.get("pane_id") == pane_id for a in agentes_del_tablero(s.hub.board or {}))

    programadas = Programadas(data_directory, lanzar_claude=lanzar_programada_claude,
                              cursor_runner=lambda: getattr(app_state, "cursor_runner", None), ias=s.ias,
                              plan_cwds=lambda: cfg.plan_cwds, sesion_abierta=pane_abierto,
                              emit=s.emit_all, avisar=s.tnotify)
    medidor_back = MedidorBack()
    vigilante_back = VigilanteBack(medidor_back)
    registro_app = RegistroApp(registro_dir or carpeta_registro_app(os.environ))
    propuestas = PropuestasStore(data_directory / "telemetria" / "propuestas.json",
                                 wall=lambda: datetime.now(timezone.utc))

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

    class _SinVolcado:
        def flush(self) -> None:
            pass

    async def ejecutar_resumen(semana: str) -> None:
        try:
            await telemetria_resumen.generar_resumen(
                directorio=telemetria.directorio, semana=semana, propuestas=propuestas, biblioteca=library,
                push=s.push, handler=s.telemetria_handler or _SinVolcado(), telemetria=telemetria,
                ahora=datetime.now().astimezone())
        except Exception:
            log.exception("no pude generar el resumen semanal")

    resumen_semanal = ResumenSemanal(data_directory, lambda: cfg.telemetria_resumen_hora,
                                     lambda: cfg.telemetria_resumen_dias, ejecutar_resumen)
    s.push.avisos.registrar_kind("resumen")

    s.__dict__.update(programadas=programadas, medidor_back=medidor_back, vigilante_back=vigilante_back,
                      registro_app=registro_app, propuestas=propuestas,
                      metrica_actual_propuesta=metrica_actual_propuesta, resumen_semanal=resumen_semanal)
