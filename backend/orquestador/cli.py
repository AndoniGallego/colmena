import argparse
import asyncio
import contextlib
import logging
import getpass
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import instalador, logs
from .config import data_dir, load_config, load_secret, save_config


def set_pin() -> int:
    os.umask(0o077)
    directory = data_dir()
    cfg = load_config(directory)
    pin = getpass.getpass("PIN nuevo: ")
    repetir = getpass.getpass("Repetí el PIN: ") if sys.stdin.isatty() else pin
    err = instalador.aplicar_pin(cfg, pin, repetir)
    if err:
        print(err, file=sys.stderr)
        return 1
    save_config(cfg, directory)
    print(f"PIN guardado en {directory / 'config.toml'}")
    return 0


# Con SSE abiertos uvicorn espera para siempre que los clientes se vayan: systemd terminaba con SIGKILL a los 90 s.
GRACIA_APAGADO_S = 5


def config_uvicorn(app, host: str, port: int, log_level: str, lifespan: str):
    import uvicorn

    return uvicorn.Config(
        app,
        host=host,
        port=port,
        log_level=log_level,
        lifespan=lifespan,
        proxy_headers=False,
        forwarded_allow_ips="",
        ws_max_size=65536,
        timeout_graceful_shutdown=GRACIA_APAGADO_S,
    )


def servidores(app, viewer_app, cfg):
    import uvicorn

    from .entrada import listeners, pila_para, pila_visor_para

    ls = listeners(cfg)
    out: list = []
    first_app = True
    for lst in ls:
        if lst.rol == "app":
            wrapped = pila_para(lst.modo, cfg)(app)
            log_level = "info" if first_app else "warning"
            lifespan = "on" if first_app else "off"
            first_app = False
        else:
            wrapped = pila_visor_para(lst.modo, cfg)(viewer_app)
            log_level = "warning"
            lifespan = "off"
        srv = uvicorn.Server(config_uvicorn(wrapped, lst.host, lst.puerto, log_level, lifespan))
        if out:
            srv.capture_signals = contextlib.nullcontext
        out.append(srv)
    if out:
        # Solo el primero atrapa SIGTERM/SIGINT: los demás se apagan a la vez, no uno detrás del otro.
        primero = out[0]
        original = primero.handle_exit

        def handle_exit(sig, frame):
            original(sig, frame)
            for otro in out[1:]:
                otro.should_exit = True

        primero.handle_exit = handle_exit
    return out


async def _run(app, cfg) -> None:
    from .biblioteca_viewer import create_viewer_app
    from .entrada import listeners

    log = logging.getLogger("orquestador")
    ls = listeners(cfg)
    viewer_app = None
    if any(lst.rol == "visor" for lst in ls):
        viewer_app = create_viewer_app(app.state.library, app.state.secret, app.state.epoch, cfg)

    servers = servidores(app, viewer_app, cfg)
    tasks: list = []

    async def run_secondary(srv, puerto: int):
        try:
            await srv.serve()
        except SystemExit:
            log.error("no se pudo abrir el puerto %s", puerto)

    for srv, lst in zip(servers[1:], ls[1:]):
        tasks.append(asyncio.create_task(run_secondary(srv, lst.puerto)))

    await servers[0].serve()
    for srv, task in zip(servers[1:], tasks):
        srv.should_exit = True
        await task


def recargar_sesiones() -> int:
    from .recarga import cliente_recargar
    from .rutas import socket_recarga

    ruta = socket_recarga()
    if ruta is None:
        print("Colmena no está andando; no hay sesiones para recargar")
        return 0
    ok, data = cliente_recargar(ruta)
    if not ok and data.get("offline"):
        print("Colmena no está andando; no hay sesiones para recargar")
        return 0
    if not data.get("ok"):
        print(data.get("error", "error al recargar sesiones"), file=sys.stderr)
        return 1
    print(
        f"Colmena: {data['recargadas']} sesiones recargadas, "
        f"{data['esperando']} se recargan cuando terminen"
    )
    return 0


def publicar_cmd(*, guardian: bool, ensayo: bool, forzar: bool = False) -> int:
    import asyncio
    import subprocess
    from datetime import datetime

    from .publicar import publicar
    from .recarga import cliente_fondo
    from .rutas import socket_guardian, socket_recarga
    from .ver_terminal import _tablero_remoto, es_cwd_interno

    directorio = data_dir()

    def correr(args, cwd):
        res = subprocess.run(args, cwd=cwd, capture_output=args[0] == "git", text=True)
        return res.returncode, res.stdout or ""

    def tablero() -> dict:
        ruta = socket_guardian()
        if ruta is None:
            raise OSError("no hay socket del guardián")
        return asyncio.run(_tablero_remoto(ruta))

    def fondo():
        ruta = socket_recarga()
        return cliente_fondo(ruta) if ruta is not None else None

    return publicar(
        guardian=guardian, ensayo=ensayo, forzar=forzar, fondo=fondo, correr=correr, tablero=tablero, directorio=directorio,
        cfg=load_config(directorio), ahora=lambda: datetime.now().astimezone(), imprimir=print,
        repo=Path(__file__).resolve().parents[2], es_interna=es_cwd_interno,
    )


def serve() -> int:
    import logging

    from .app import create_app
    from .entrada import EntradaInvalida, avisos, listeners, modos, origenes_principales
    from .state import StateStore

    os.umask(0o077)
    logs.configurar()
    log = logging.getLogger("orquestador")
    directory = data_dir()
    cfg = load_config(directory)
    if not cfg.pin:
        print("Falta el PIN. Corré `uv run orquestador set-pin` y volvé a arrancar.", file=sys.stderr)
        return 1
    if not cfg.pin.startswith("pbkdf2$"):
        print("El PIN de config.toml no está hasheado. Corré `uv run orquestador set-pin`.", file=sys.stderr)
        return 1
    try:
        listeners(cfg)
    except EntradaInvalida as exc:
        print(f"Config de entrada inválida: {exc}", file=sys.stderr)
        return 1
    if "tailscale" in modos(cfg) and not cfg.app_origin:
        print(
            "Config de entrada inválida: falta app_origin (ORQ_APP_ORIGIN) para el modo tailscale",
            file=sys.stderr,
        )
        return 1
    cfg.app_origin, cfg.viewer_origin = origenes_principales(cfg)
    for aviso in avisos(cfg):
        log.warning(aviso)
    from . import rutas

    ganchos_socket = rutas.socket_ganchos()
    if ganchos_socket is None:
        log.warning("XDG_RUNTIME_DIR no definido; canal de ganchos desactivado")
    recarga_socket = rutas.socket_recarga()
    if recarga_socket is None:
        log.warning("XDG_RUNTIME_DIR no definido; socket de recarga desactivado")
    navegador_socket = rutas.socket_navegador()
    mcp_socket = rutas.socket_mcp()
    if mcp_socket is None:
        log.warning("XDG_RUNTIME_DIR no definido; canal del MCP desactivado")
    from .telemetria import Telemetria, TelemetriaHandler

    telemetria = Telemetria(directory / "telemetria", activa=lambda: cfg.telemetria_activa)
    telemetria_handler = None
    if cfg.telemetria_activa:
        telemetria_handler = TelemetriaHandler(telemetria)
        log.addHandler(telemetria_handler)
    app = create_app(
        cfg,
        load_secret(directory),
        StateStore(directory),
        telemetria=telemetria,
        telemetria_handler=telemetria_handler,
        entrada_interna=False,
        ganchos_socket=ganchos_socket,
        recarga_socket=recarga_socket,
        navegador_socket=navegador_socket,
        mcp_socket=mcp_socket,
    )
    asyncio.run(_run(app, cfg))
    return 0


def kit(accion: str | None, dry_run: bool, check: bool) -> int:
    from . import kit_instalador as ki

    try:
        return _kit(ki, accion, dry_run, check)
    except ki.KitInvalido as e:
        print(f"ERROR: {e}", file=sys.stderr)
        return 1


def _kit(ki, accion: str | None, dry_run: bool, check: bool) -> int:
    import subprocess

    if accion not in ("instalar", "desinstalar"):
        print("Acción requerida: instalar o desinstalar", file=sys.stderr)
        return 1
    d = ki.destinos(os.environ, Path.home(), ki.KIT_DIR)
    if accion == "desinstalar":
        if dry_run or check:
            print("desinstalar no acepta --dry-run ni --check", file=sys.stderr)
            return 2
        return ki.desinstalar_kit(ki.KIT_DIR, d, print)
    modo = "check" if check else "ensayo" if dry_run else "instalar"
    correr = lambda cmd: subprocess.run(cmd, check=False).returncode  # noqa: E731
    return ki.instalar_kit(ki.KIT_DIR, ki.REPO_ROOT / "deploy", d, modo, print, correr, datetime.now)


class _SinEfectos:
    def flush(self) -> None:
        pass

    def quitar_resumenes_viejos(self, ahora=None, dias: int = 90) -> int:
        return 0


def telemetria_resumen(semana: str | None, sin_aviso: bool, como_json: bool) -> int:
    from .biblioteca import Library
    from .push import PushService
    from .telemetria import Telemetria
    from .telemetria_resumen import (DIAS_USO, PropuestasStore, ResumenSemanal, generar_resumen, leer_eventos,
                                     semana_anterior, texto_uso, uso)

    os.umask(0o077)
    directory = data_dir()
    cfg = load_config(directory)
    ahora = datetime.now().astimezone()
    objetivo = semana or semana_anterior(ahora.date())
    tel = Telemetria(directory / "telemetria", activa=lambda: cfg.telemetria_activa)
    store = PropuestasStore(directory / "telemetria" / "propuestas.json", wall=lambda: datetime.now(timezone.utc))
    if sin_aviso:
        biblioteca, push, handler = _SinEfectos(), None, _SinEfectos()
    else:
        biblioteca, push, handler = Library(cfg, directory, load_secret(directory)), PushService(directory), _SinEfectos()
        push.avisos.registrar_kind("resumen")
    try:
        datos = asyncio.run(generar_resumen(directorio=tel.directorio, semana=objetivo, propuestas=store,
                                            biblioteca=biblioteca, push=push, handler=handler, telemetria=tel,
                                            ahora=ahora, avisar=not sin_aviso, guardar=not sin_aviso))
    except ValueError:
        print("Semana inválida: usá el formato AAAA-Wnn, por ejemplo 2026-W47", file=sys.stderr)
        return 2
    if semana is None and not sin_aviso:
        ResumenSemanal(directory, lambda: "", lambda: [], lambda s: None).marcar(objetivo)
    datos["uso"] = uso(leer_eventos(tel.directorio, ahora - timedelta(days=DIAS_USO), ahora))
    if como_json:
        print(json.dumps(datos, ensure_ascii=False))
        return 0
    nuevas = datos["propuestas"]["nuevas"]
    print(f"Semana {objetivo}: {len(nuevas)} propuestas nuevas")
    for c in nuevas:
        print(f"- {c['texto']}")
    print(texto_uso(datos["uso"], DIAS_USO))
    return 0


def main() -> None:
    if sys.argv[1:2] == ["navegador"]:
        from .navegador_pc_cli import main_navegador

        sys.exit(main_navegador(sys.argv[2:]))
    if sys.argv[1:2] == ["evals"]:
        from .evals_cli import main_evals

        sys.exit(main_evals(sys.argv[2:]))
    parser = argparse.ArgumentParser(prog="orquestador")
    parser.add_argument(
        "command",
        nargs="?",
        choices=["serve", "set-pin", "descargar-modelo", "ganchos", "instalar", "exportar", "recargar-sesiones", "ver", "kit", "telemetria", "publicar"],
        default="serve",
    )
    parser.add_argument("accion", nargs="?")
    parser.add_argument("destino", nargs="?", help="carpeta destino (exportar)")
    parser.add_argument("--settings", type=Path, default=None)
    parser.add_argument("--si", action="store_true")
    parser.add_argument("--ensayo", action="store_true")
    parser.add_argument("--forzar", action="store_true", help="publicar: ignora la foto o la publicación recientes")
    parser.add_argument("--guardian", action="store_true", help="publicar: reinicia también el guardián y despierta las sesiones que trabajaban")
    parser.add_argument("--sin-servicios", action="store_true")
    parser.add_argument("--chequear", action="store_true", help="instalar: solo muestra qué requisitos tenés y cuáles faltan")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--permitir-hallazgos", action="store_true")
    parser.add_argument("--semana", default=None, help="semana ISO a resumir (telemetria resumen)")
    parser.add_argument("--sin-aviso", action="store_true", help="no guarda en la Biblioteca ni avisa")
    parser.add_argument("--json", dest="como_json", action="store_true")
    grupo_kit = parser.add_mutually_exclusive_group()
    grupo_kit.add_argument("--con-kit", dest="kit", action="store_const", const=True, default=None)
    grupo_kit.add_argument("--sin-kit", dest="kit", action="store_const", const=False)
    args = parser.parse_args()
    if args.command == "ganchos":
        sys.exit(instalador.ganchos(args.accion, args.settings, args.si))
    if args.command == "instalar" and args.chequear:
        sys.exit(instalador.chequear_requisitos())
    if args.command == "instalar":
        sys.exit(instalador.instalar(ensayo=args.ensayo, sin_servicios=args.sin_servicios, kit=args.kit))
    if args.command == "exportar":
        destino = args.destino or args.accion
        if not destino:
            print("Falta la carpeta destino. Ejemplo: uv run orquestador exportar ~/colmena-para-compartir", file=sys.stderr)
            sys.exit(1)
        from .exportar import exportar

        sys.exit(exportar(destino, args.permitir_hallazgos))
    if args.command == "kit":
        sys.exit(kit(args.accion, args.dry_run, args.check))
    if args.command == "telemetria":
        if args.accion != "resumen":
            print("Acción requerida: resumen", file=sys.stderr)
            sys.exit(1)
        sys.exit(telemetria_resumen(args.semana, args.sin_aviso, args.como_json))
    if args.command == "recargar-sesiones":
        sys.exit(recargar_sesiones())
    if args.command == "publicar":
        sys.exit(publicar_cmd(guardian=args.guardian, ensayo=args.ensayo, forzar=args.forzar))
    if args.command == "ver":
        from .ver_terminal import ver_terminal

        sys.exit(ver_terminal(args.accion))
    commands = {"set-pin": set_pin, "descargar-modelo": instalador.descargar_modelo}
    sys.exit(commands.get(args.command, serve)())


if __name__ == "__main__":
    main()
