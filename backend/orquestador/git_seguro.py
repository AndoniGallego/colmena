"""git de solo lectura sobre repos de sesiones: nada de la config del repo puede ejecutar programas.

El repo lo eligió la sesión (o vino de afuera con su `.git`): fsmonitor, hooks, filtros clean/smudge/process,
textconv, diffs externos y transportes se anulan (por `-c`, opciones o entorno), y lo que no se puede anular
de antemano hace que no se lea.
"""
import asyncio
import os
import re
from typing import Optional

TIMEOUT = 10.0
SUBCOMANDOS_LECTURA = frozenset({"rev-parse", "symbolic-ref", "merge-base", "rev-list", "log", "diff", "status",
                                 "config", "ls-files"})
OPCIONES = ("--no-pager", "--literal-pathspecs",
            "-c", "core.quotepath=off", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null",
            "-c", "core.pager=cat", "-c", "core.untrackedCache=false", "-c", "protocol.allow=never",
            "-c", "log.showSignature=false", "-c", "diff.renameLimit=400", "-c", "core.sshCommand=false",
            "-c", "credential.helper=", "-c", "core.abbrev=7", "-c", "diff.submodule=short",
            "-c", "status.submoduleSummary=false")
# El diff externo no se anula por `-c` (en git 2.34 `diff.external=` vacío rompe el diff): cada diff/log lleva esto.
SIN_EJECUTAR = ("--no-ext-diff", "--no-textconv", "--no-color")
FILTRO_RE = re.compile(r"^filter\.(.+)\.(clean|smudge|process)$", re.IGNORECASE)
NOMBRE_FILTRO_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
# Partial clone y remotos con programa propio: un fetch "lazy" podría ejecutarlos. Esos repos no se leen.
RARA_RE = re.compile(r"^(extensions\.partialclone|remote\..+\.(promisor|vcs|uploadpack|receivepack))$",
                     re.IGNORECASE)
CONFIG_REGEXP = (r"^(filter\..*\.(clean|smudge|process)|extensions\.partialclone"
                 r"|remote\..*\.(promisor|vcs|uploadpack|receivepack))$")
# Entornos que tocan qué config o qué objetos lee git: sobre un repo ajeno se arranca sin ninguno.
# GIT_ALLOW_PROTOCOL pisa cualquier `protocol.<x>.allow` del repo: ningún transporte (ni `ext::`).
ENTORNO_FIJO = {"GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0", "GIT_CONFIG_NOSYSTEM": "1",
                "GIT_ATTR_NOSYSTEM": "1", "GIT_NO_REPLACE_OBJECTS": "1", "GIT_ALLOW_PROTOCOL": "none",
                "LC_ALL": "C"}


class ConfigRara(Exception):
    """La config del repo trae algo que no sé anular (o no se pudo leer): mejor no leerlo."""


def entorno() -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(ENTORNO_FIJO)
    return env


def _indice(args) -> int:
    """Posición del primer argumento que no es opción (ni valor de `-c`); -1 si no hay."""
    saltar = False
    for i, a in enumerate(args):
        if saltar:
            saltar = False
        elif a == "-c":
            saltar = True
        elif not a.startswith("-"):
            return i
    return -1


def subcomando(args) -> str:
    i = _indice(list(args))
    return args[i] if i >= 0 else ""


def anular_filtros(salida: str) -> list:
    """`-c` que apagan cada filtro definido en la config (salida de `config -z`).

    ConfigRara si un nombre no es razonable o si hay partial clone / remotos con programa propio.
    """
    nombres: list = []
    for registro in salida.split("\0"):
        clave = registro.split("\n", 1)[0]
        if RARA_RE.match(clave):
            raise ConfigRara(clave)
        m = FILTRO_RE.match(clave)
        if not m:
            continue
        nombre = m.group(1)
        if not NOMBRE_FILTRO_RE.match(nombre):
            raise ConfigRara(nombre)
        if nombre not in nombres:
            nombres.append(nombre)
    out: list = []
    for n in nombres:
        for k in ("clean", "smudge", "process"):
            out += ["-c", f"filter.{n}.{k}="]
        out += ["-c", f"filter.{n}.required=false"]
    return out


async def _correr(cmd: list, cwd: str, timeout: float) -> tuple:
    """(código de salida, stdout); código None si no arrancó o tardó demasiado."""
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd, cwd=cwd, env=entorno(), stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
    except OSError:
        return None, b""
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), timeout)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        return None, b""
    return proc.returncode, out


async def _exec(cmd: list, cwd: str, timeout: float) -> Optional[bytes]:
    rc, out = await _correr(cmd, cwd, timeout)
    return out if rc == 0 else None


async def filtros(cwd: Optional[str], timeout: float = TIMEOUT) -> list:
    """Lee (sin ejecutar nada) la config y devuelve los `-c` que anulan los filtros.

    Falla cerrado: ConfigRara si la config no se pudo leer o trae algo que no sé anular.
    """
    rc, crudo = await _correr(["git", *OPCIONES, "config", "-z", "--get-regexp", CONFIG_REGEXP], cwd, timeout)
    if rc == 1 and not crudo:
        return []
    if rc != 0:
        raise ConfigRara("no se pudo leer la config")
    return anular_filtros(crudo.decode(errors="replace"))


def comando(args, extra: tuple = ()) -> list:
    """Línea de git blindada: opciones fijas, `extra` (filtros anulados) y, en diff/log, sin diff externo ni textconv."""
    args = list(args)
    i = _indice(args)
    if i >= 0 and args[i] in ("diff", "log"):
        args[i + 1:i + 1] = [x for x in SIN_EJECUTAR if x not in args]
    return ["git", *OPCIONES, *extra, *args]


async def correr_git(cwd: str, args: list, extra: tuple = (), timeout: float = TIMEOUT) -> Optional[bytes]:
    """Corre un subcomando de lectura con las opciones fijas; None si falla, tarda o no está permitido."""
    sub = subcomando(args)
    if sub not in SUBCOMANDOS_LECTURA:
        raise ValueError(f"subcomando de git no permitido: {sub}")
    if sub == "config" and "--get-regexp" not in args:
        raise ValueError("solo se permite leer la config")
    return await _exec(comando(args, extra), cwd, timeout)
