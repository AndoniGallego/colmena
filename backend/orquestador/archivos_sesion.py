"""Archivos de la carpeta de una sesión para el `@archivo` de la caja del chat.

Solo rutas relativas a la carpeta de la sesión: nada que salga de ella (ni por `..` ni por symlink), nada de
.env, llaves o credenciales, ni carpetas de dependencias. Con git se respeta .gitignore (rastreados y no
rastreados); sin git se recorre la carpeta con tope."""
import asyncio
import fnmatch
import os
import posixpath
import time
import unicodedata
from typing import Awaitable, Callable, Optional

from . import git_seguro
from .cierre_dia import nombres
from .dominio import TraspasoError

MAX_Q = 200
LIMITE = 30
MAX_LISTA = 20000
MAX_PROFUNDIDAD = 8
TTL = 15.0
MAX_CACHE = 16
TIMEOUT_GIT = 5.0

# Lo que nunca se ofrece, se mire el nombre de la carpeta o del archivo (sin distinguir mayúsculas).
SECRETOS = (".env*", "*.env", "*.tfstate", "*.tfstate.*", "*_history", "auth.json", ".envrc", ".netrc", ".npmrc", ".pypirc", ".pgpass", "*.pem", "*.key", "*.p12",
            "*.pfx", "*.jks", "*.keystore", "*.kdbx", "id_*", "*credential*", "*secret*", "*password*", "*token*",
            ".ssh", ".gnupg", ".aws", ".docker", ".kube", ".git")
CARPETAS_FUERA = frozenset({"node_modules", ".venv", "venv", "__pycache__", ".mypy_cache", ".pytest_cache", ".tox",
                            ".cache", ".next", ".nuxt", "vendor", ".idea", ".gradle", ".terraform"})


def _tramo_prohibido(tramo: str) -> bool:
    t = tramo.casefold()
    return t in CARPETAS_FUERA or any(fnmatch.fnmatchcase(t, p) for p in SECRETOS)


def _invisible(c: str) -> bool:
    """Control, formato (bidi, ancho cero) o separador que no sea el espacio: hacen engañoso el nombre."""
    cat = unicodedata.category(c)
    return cat in ("Cc", "Cf", "Zl", "Zp") or (cat == "Zs" and c != " ")


def ruta_permitida(rel: str) -> bool:
    if not rel or rel.startswith("/") or "\\" in rel or any(_invisible(c) for c in rel):
        return False
    partes = rel.split("/")
    return all(p not in ("", ".", "..") and not _tramo_prohibido(p) for p in partes)


def adentro(raiz_real: str, rel: str) -> bool:
    """El archivo, con symlinks resueltos, existe y queda dentro de la carpeta."""
    real = os.path.realpath(os.path.join(raiz_real, rel))
    return (real.startswith(raiz_real.rstrip("/") + "/") and os.path.isfile(real)
            and ruta_permitida(os.path.relpath(real, raiz_real)))


def _recorrer(raiz: str) -> list:
    out = []
    for actual, dirs, archivos in os.walk(raiz, followlinks=False):
        rel_dir = os.path.relpath(actual, raiz)
        nivel = 0 if rel_dir == "." else rel_dir.count(os.sep) + 1
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and not _tramo_prohibido(d)
                         and nivel < MAX_PROFUNDIDAD)
        for nombre in sorted(archivos):
            out.append(nombre if rel_dir == "." else f"{rel_dir}/{nombre}")
            if len(out) >= MAX_LISTA:
                return out
    return out


async def _de_git(raiz: str) -> Optional[list]:
    crudo = await git_seguro.correr_git(raiz, ["ls-files", "-co", "--exclude-standard", "-z"], timeout=TIMEOUT_GIT)
    if crudo is None:
        return None
    rutas = [r for r in crudo.decode("utf-8", errors="replace").split("\0") if r]
    return rutas[:MAX_LISTA]


def _plegar(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto.casefold()) if not unicodedata.combining(c))


def _subsecuencia(q: str, texto: str) -> bool:
    it = iter(texto)
    return all(c in it for c in q)


def puntaje(rel: str, q: str) -> Optional[tuple]:
    """Menor es mejor; None si no coincide. Primero el nombre, después la ruta, después letras salteadas."""
    ruta = _plegar(rel)
    base = posixpath.basename(ruta)
    if not q:
        return (0, rel.count("/"), len(rel))
    if base.startswith(q):
        nivel = 0
    elif q in base:
        nivel = 1
    elif q in ruta:
        nivel = 2
    elif _subsecuencia(q, ruta):
        nivel = 3
    else:
        return None
    return (nivel, len(rel), rel)


class _Cache:
    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self.clock = clock
        self._d: dict = {}

    def get(self, raiz: str) -> Optional[list]:
        hit = self._d.get(raiz)
        return hit[1] if hit and self.clock() - hit[0] < TTL else None

    def put(self, raiz: str, rutas: list) -> None:
        self._d[raiz] = (self.clock(), rutas)
        while len(self._d) > MAX_CACHE:
            self._d.pop(next(iter(self._d)))


_CACHE = _Cache()


async def listar(cwd: str, q: str = "", limite: int = LIMITE, cache: Optional[_Cache] = None) -> dict:
    if not isinstance(q, str) or len(q) > MAX_Q or any(ord(c) < 32 or ord(c) == 127 for c in q):
        raise TraspasoError(400, "búsqueda inválida")
    if not isinstance(cwd, str) or not cwd.startswith("/"):
        raise TraspasoError(404, "No sé en qué carpeta está esa sesión")
    raiz = os.path.realpath(cwd)
    if not os.path.isdir(raiz):
        raise TraspasoError(404, "No sé en qué carpeta está esa sesión")
    rutas = cache.get(raiz) if cache else None
    if rutas is None:
        rutas = await _de_git(raiz)
        if rutas is None:
            rutas = await asyncio.to_thread(_recorrer, raiz)
        rutas = [r for r in rutas if ruta_permitida(r)]
        if cache:
            cache.put(raiz, rutas)
    clave = _plegar(q.strip())
    candidatos = sorted((p, r) for r in rutas if (p := puntaje(r, clave)) is not None)
    out = []
    for _p, rel in candidatos:
        if len(out) >= limite:
            break
        if await asyncio.to_thread(adentro, raiz, rel):
            out.append(rel)
    return {"archivos": out, "recortado": len(candidatos) > len(out)}


class ArchivosSesionService:
    def __init__(self, board: Callable[[], Awaitable[Optional[dict]]], protected_panes: Callable[[], set] = set,
                 protected_workspaces: Optional[list] = None):
        self.board = board
        self.protected_panes = protected_panes
        self.protected = {w.strip().casefold() for w in (protected_workspaces or []) if isinstance(w, str)}
        self.cache = _Cache()

    async def buscar(self, pane_id: str, q: str) -> dict:
        agent = await ubicar_sesion(self.board, pane_id, self.protected_panes, self.protected)
        return await listar(agent.get("cwd") or "", q, cache=self.cache)


async def ubicar_sesion(board: Callable[[], Awaitable[Optional[dict]]], pane_id: str, protected_panes: Callable[[], set],
                        protected: set) -> dict:
    """El agente de Claude de ese panel, o TraspasoError si no está abierto o es un panel protegido."""
    if not pane_id or len(pane_id) > 64:
        raise TraspasoError(400, "pane_id inválido")
    tablero = await board()
    agent, ws = next(((a, w) for _n, _d, a, w in nombres(tablero).values()
                      if (a or {}).get("pane_id") == pane_id), (None, None))
    if agent is None or agent.get("kind") != "claude":
        raise TraspasoError(404, "Esa sesión ya no está abierta")
    if pane_id in protected_panes() or ((ws or {}).get("label") or "").strip().casefold() in protected:
        raise TraspasoError(400, "Esa sesión no admite esto desde acá")
    return agent
