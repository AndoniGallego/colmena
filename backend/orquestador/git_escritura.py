"""git que escribe en repos de sesiones (preparar, sacar de lo preparado, descartar, commit). Nunca push.

Aparte de `git_seguro` (que sigue siendo solo lectura) y con su mismo blindaje: opciones fijas, entorno sin `GIT_*`
heredados y filtros anulados. Encima, una allowlist cerrada por subcomando (cada argumento se valida, no solo el
subcomando), y `-c` que apagan firma, editores y gc automático: firmar o correr hooks ejecutaría programas que
eligió el repo. Las rutas tienen que venir de la lista que calculó el servidor.
"""
import asyncio
from dataclasses import dataclass
from pathlib import Path

from . import git_seguro

TIMEOUT = 20.0
OPCIONES_ESCRITURA = ("-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", "-c", "gpg.program=false",
                      "-c", "gpg.openpgp.program=false", "-c", "gpg.ssh.program=false", "-c", "gpg.x509.program=false",
                      "-c", "core.editor=false", "-c", "sequence.editor=false", "-c", "commit.template=",
                      "-c", "commit.verbose=false", "-c", "gc.auto=0", "-c", "maintenance.auto=false",
                      "-c", "apply.whitespace=nowarn", "-c", "core.splitIndex=false")
APPLY_OPCIONES = frozenset({"--cached", "-R", "--check", "--recount", "--whitespace=nowarn"})
APPLY_OBLIGATORIAS = frozenset({"--recount", "--whitespace=nowarn"})
COMMIT = ("-q", "--no-verify", "--no-post-rewrite", "--cleanup=whitespace", "-F", "-")
OCUPADO = "index.lock"


class NoPermitido(ValueError):
    """Argumentos fuera de la allowlist: no se corre nada."""


@dataclass
class Resultado:
    rc: int
    out: bytes
    err: str

    @property
    def ocupado(self) -> bool:
        """Otro git (la sesión) tiene el índice tomado."""
        return self.rc != 0 and OCUPADO in self.err


def ruta_valida(path: str) -> bool:
    if not path or "\0" in path or path.startswith(("/", "-")) or "\\" in path:
        return False
    return all(p not in ("", ".", "..") for p in path.split("/")) and not path.startswith(".git/") and path != ".git"


def _rutas(resto: list, rutas: frozenset) -> None:
    if not resto:
        raise NoPermitido("faltan rutas")
    for p in resto:
        if not ruta_valida(p) or p not in rutas:
            raise NoPermitido(f"ruta no permitida: {p!r}")


def validar_args(args, rutas: frozenset = frozenset()) -> str:
    """Devuelve el subcomando si `args` entra en la allowlist; NoPermitido si no."""
    args = list(args)
    if not args:
        raise NoPermitido("sin subcomando")
    sub, resto = args[0], args[1:]
    if sub == "apply":
        if not resto or resto[-1] != "-":
            raise NoPermitido("apply solo lee el parche de stdin")
        opciones = resto[:-1]
        if len(set(opciones)) != len(opciones) or not set(opciones) <= APPLY_OPCIONES:
            raise NoPermitido("opción de apply no permitida")
        if not APPLY_OBLIGATORIAS <= set(opciones):
            raise NoPermitido("apply sin --recount o --whitespace=nowarn")
        return sub
    if sub == "add":
        if resto[:1] != ["--"]:
            raise NoPermitido("add solo con rutas explícitas")
        _rutas(resto[1:], rutas)
        return sub
    if sub == "reset":
        if resto[:2] != ["-q", "--"]:
            raise NoPermitido("reset solo para sacar archivos del índice")
        _rutas(resto[2:], rutas)
        return sub
    if sub == "commit":
        if tuple(resto) != COMMIT:
            raise NoPermitido("commit con opciones no permitidas")
        return sub
    raise NoPermitido(f"subcomando de git no permitido: {sub}")


def comando(args, extra: tuple = ()) -> list:
    return ["git", *git_seguro.OPCIONES, *OPCIONES_ESCRITURA, *extra, *args]


async def correr(cwd: str, args, rutas: frozenset = frozenset(), extra: tuple = (), entrada: bytes = b"",
                 timeout: float = TIMEOUT) -> Resultado:
    """Corre un subcomando de escritura validado. El parche o el mensaje van por stdin, nunca como archivo."""
    validar_args(args, rutas)
    if not cwd or not Path(cwd).is_absolute() or not Path(cwd).is_dir():
        raise NoPermitido("carpeta inválida")
    try:
        proc = await asyncio.create_subprocess_exec(
            *comando(args, extra), cwd=cwd, env=git_seguro.entorno(), stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    except OSError as exc:
        return Resultado(-1, b"", str(exc))
    try:
        out, err = await asyncio.wait_for(proc.communicate(entrada), timeout)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        return Resultado(-1, b"", "git tardó demasiado")
    return Resultado(proc.returncode, out, err.decode(errors="replace")[-2000:])


def dentro(top: str, carpeta: str) -> bool:
    """La carpeta de la sesión está dentro del repo (un `core.worktree` raro apuntaría a otro lado)."""
    try:
        raiz, c = Path(top).resolve(), Path(carpeta).resolve()
    except OSError:
        return False
    return c == raiz or raiz in c.parents
