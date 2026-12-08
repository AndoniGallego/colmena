"""Chequeo de requisitos de Colmena antes de instalar.

Solo mira (which y comandos de versión). Lo único que puede correr es el instalador
oficial de lo que va sin sudo (uv, Herdr), y solo con confirmación explícita.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol


class InstaladorCtx(Protocol):
    """Lo que el chequeo usa del contexto del instalador (instalador.InstaladorCtx)."""

    home: Path
    plataforma: str
    version_python: tuple[int, ...]
    dir_linger: Path

    def usuario(self) -> str: ...
    def which(self, nombre: str) -> str | None: ...
    def consultar(self, cmd: list[str], timeout: float = 5) -> tuple[int, str]: ...
    def correr(self, cmd: list[str], cwd: Path | None = None, timeout: float | None = None) -> int: ...
    def confirmar(self, texto: str, default: bool = False) -> bool: ...
    def imprimir(self, linea: str) -> None: ...

UV_OFICIAL = "curl -LsSf https://astral.sh/uv/install.sh | sh"
HERDR_OFICIAL = "curl -fsSL https://herdr.dev/install.sh | sh"
NODE_MINIMO = 20
PYTHON_MINIMO = (3, 10)


@dataclass(frozen=True)
class Requisito:
    clave: str
    nombre: str
    obligatorio: bool
    para_que: str
    como: str
    instalar: str | None = None  # instalador oficial sin sudo; se ofrece con confirmación
    binario: str | None = None
    args_version: tuple[str, ...] = ("--version",)


REQUISITOS: tuple[Requisito, ...] = (
    Requisito("linux", "Linux", True, "Colmena corre como servicio de Linux",
              "Colmena solo funciona en Linux"),
    Requisito("systemd", "systemd de usuario", True,
              "deja corriendo el back y el guardián de terminales (systemctl --user)",
              "viene con la mayoría de las distribuciones; entrá con una sesión de usuario normal",
              binario="systemctl"),
    Requisito("linger", "linger de systemd", False,
              "que los servicios sigan al cerrar la sesión",
              'loginctl enable-linger "$USER"  (puede pedir sudo)'),
    Requisito("python", "Python", True, "el back de Colmena (3.10 o más)",
              "uv lo baja solo; si no, instalá Python 3.10+ con el gestor de tu sistema"),
    Requisito("uv", "uv", True, "instala y arranca el back y los servicios",
              UV_OFICIAL, instalar=UV_OFICIAL, binario="uv"),
    Requisito("node", "Node", True, f"arma la pantalla de Colmena ({NODE_MINIMO} o más)",
              "https://nodejs.org o el gestor de paquetes de tu sistema", binario="node"),
    Requisito("npm", "npm", True, "arma la pantalla de Colmena",
              "viene con Node; reinstalá Node si no está", binario="npm"),
    Requisito("claude", "Claude Code", True, "las sesiones que Colmena muestra y maneja",
              "curl -fsSL https://claude.ai/install.sh | bash", binario="claude"),
    Requisito("herdr", "Herdr", False, "terminales con Herdr además del guardián propio",
              HERDR_OFICIAL, instalar=HERDR_OFICIAL, binario="herdr"),
    Requisito("tailscale", "Tailscale", False, "entrar a Colmena desde el celu u otra compu",
              "https://tailscale.com/download (pide sudo; Colmena no lo instala ni lo corre)",
              binario="tailscale", args_version=("version",)),
    Requisito("glab", "glab", False, "ver tus MRs de GitLab en Colmena",
              "https://gitlab.com/gitlab-org/cli#installation", binario="glab"),
)


@dataclass
class Resultado:
    req: Requisito
    ok: bool
    version: str | None = None
    nota: str = ""


def _version(texto: str) -> str | None:
    primera = (texto or "").strip().splitlines()[0] if (texto or "").strip() else ""
    m = re.search(r"\d+(?:\.\d+)*", primera)
    return m.group(0) if m else None


def _mayor(version: str | None) -> int:
    try:
        return int((version or "").split(".")[0])
    except ValueError:
        return 0


def _binario(ctx: InstaladorCtx, req: Requisito) -> Resultado:
    ruta = ctx.which(req.binario or req.clave)
    if not ruta:
        return Resultado(req, False)
    rc, out = ctx.consultar([ruta, *req.args_version])
    version = _version(out) if rc == 0 else None
    if req.clave == "node" and version and _mayor(version) < NODE_MINIMO:
        return Resultado(req, False, version, f"tenés {version}; hace falta {NODE_MINIMO} o más")
    return Resultado(req, True, version)


def chequear(ctx: InstaladorCtx) -> list[Resultado]:
    reqs = {r.clave: r for r in REQUISITOS}
    linux = ctx.plataforma.startswith("linux")
    out = [Resultado(reqs["linux"], linux, "sí" if linux else None)]
    if not linux:
        return out
    systemd = _binario(ctx, reqs["systemd"])
    if systemd.ok:
        rc, _ = ctx.consultar([ctx.which("systemctl") or "systemctl", "--user", "show-environment"])
        if rc != 0:
            systemd = Resultado(reqs["systemd"], False, systemd.version, "no responde systemctl --user")
    out.append(systemd)
    linger = (ctx.dir_linger / ctx.usuario()).exists()
    out.append(Resultado(reqs["linger"], linger, "activo" if linger else None))
    py = ".".join(str(n) for n in ctx.version_python)
    py_ok = tuple(ctx.version_python[:2]) >= PYTHON_MINIMO
    out.append(Resultado(reqs["python"], py_ok, py, "" if py_ok else "hace falta 3.10 o más"))
    for clave in ("uv", "node", "npm", "claude", "herdr", "tailscale", "glab"):
        out.append(_binario(ctx, reqs[clave]))
    return out


def tabla(resultados: list[Resultado]) -> list[str]:
    ancho = max(len(r.req.nombre) for r in resultados)
    lineas = ["Requisitos de Colmena:"]
    for r in resultados:
        nombre = r.req.nombre.ljust(ancho)
        if r.ok:
            lineas.append(f"  ok  {nombre}  {r.version or 'instalado'}")
            continue
        marca = "✗ " if r.req.obligatorio else "– "
        tipo = "obligatorio" if r.req.obligatorio else "opcional"
        detalle = f"falta ({tipo}): {r.req.para_que}"
        if r.nota:
            detalle += f"; {r.nota}"
        lineas.append(f"  {marca}  {nombre}  {detalle}")
        lineas.append(f"        Cómo: {r.req.como}")
    return lineas


def _ofrecer(ctx: InstaladorCtx, r: Resultado) -> None:
    cmd = r.req.instalar
    if not cmd:
        return
    ctx.imprimir("")
    ctx.imprimir(f"{r.req.nombre} se instala sin sudo con su método oficial:")
    ctx.imprimir(f"  {cmd}")
    if not ctx.confirmar(f"¿Corro ese comando para instalar {r.req.nombre}?", default=False):
        ctx.imprimir(f"No instalé {r.req.nombre}.")
        return
    if ctx.correr(["sh", "-c", cmd]) != 0:
        ctx.imprimir(f"Falló la instalación de {r.req.nombre}; probá a mano con el comando de arriba.")
        return
    nombre = r.req.binario or r.req.clave
    if ctx.which(nombre):
        ctx.imprimir(f"{r.req.nombre} instalado.")
    elif (ctx.home / ".local" / "bin" / nombre).exists():
        ctx.imprimir(
            f"{r.req.nombre} quedó en {ctx.home / '.local' / 'bin'}, que no está en tu PATH: "
            "sumalo al PATH (o abrí otra terminal) y volvé a correr el instalador."
        )


def chequeo_inicial(ctx: InstaladorCtx, *, ofrecer: bool) -> bool:
    """Muestra la tabla; con ofrecer, propone instalar lo que va sin sudo. True si se puede seguir."""
    resultados = chequear(ctx)
    if not resultados[0].ok:
        ctx.imprimir(
            f"Colmena solo funciona en Linux (esta máquina es {ctx.plataforma}). No toqué nada."
        )
        return False
    for linea in tabla(resultados):
        ctx.imprimir(linea)
    sistema = next(r for r in resultados if r.req.clave == "systemd")
    if not sistema.ok:
        ctx.imprimir(
            "Colmena corre como servicio de systemd de usuario y acá no está disponible "
            f"({sistema.nota or 'falta systemctl'}). No toqué nada."
        )
        return False
    if ofrecer:
        for r in resultados:
            if not r.ok and r.req.instalar:
                _ofrecer(ctx, r)
        resultados = chequear(ctx)
    faltan = [r.req.nombre for r in resultados if r.req.obligatorio and not r.ok]
    if faltan:
        ctx.imprimir(f"Faltan requisitos obligatorios: {', '.join(faltan)}. Instalalos y volvé a correr el instalador.")
        return False
    return True
