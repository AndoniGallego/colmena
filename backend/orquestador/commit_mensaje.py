"""Mensaje del commit hecho desde Colmena: borrador sin LLM, limpieza, ramas protegidas y la propuesta de la sesión.

La propuesta que manda una sesión por MCP (`colmena_proponer_commit`) es un dato: se muestra como sugerencia
editable y nunca se commitea sola.
"""
import re
import time
from pathlib import PurePosixPath
from typing import Callable, Optional

from .envio_sesion import bloque_datos

MAX_TITULO = 72
MAX_MENSAJE = 5000
MAX_PROPUESTA = 2000
MAX_PROPUESTAS = 200
TTL_PROPUESTA = 3600.0
MAX_LISTA = 20
PROTEGIDAS = frozenset({"main", "master", "develop"})
PREFIJOS_PROTEGIDOS = ("release", "hotfix")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f​-‏‪-‮⁦-⁩]")
GENERICAS = frozenset({"src", "lib", "app", "source"})
TEST_RE = re.compile(r"(^|/)(tests?|__tests__)/|(^|/)test_[^/]*$|_test\.[^/]+$|\.(test|spec)\.[^/]+$")
DOC_RE = re.compile(r"(^|/)docs?/|\.(md|mdx|rst)$", re.IGNORECASE)


def rama_protegida(rama: str, origin_head: str = "") -> bool:
    """main/master/develop, la rama por defecto de origin y las release*/hotfix*: piden confirmar con el nombre."""
    if rama in PROTEGIDAS:
        return True
    if origin_head.startswith("origin/") and rama == origin_head[len("origin/"):]:
        return True
    return any(rama == p or rama.startswith((p + "/", p + "-")) for p in PREFIJOS_PROTEGIDOS)


def bloqueo_commit(estado: dict) -> str:
    """Motivo (en palabras de Ando) por el que no se puede commitear; vacío si se puede."""
    if not estado.get("rama"):
        return "HEAD suelto: no hay una rama donde commitear"
    en_curso = estado.get("en_curso") or []
    if en_curso:
        return f"Hay un {en_curso[0]} a medio hacer: terminalo desde la sesión"
    if not estado.get("preparados"):
        return "No hay nada preparado para commitear"
    if not estado.get("email"):
        return "Falta configurar user.email en git"
    return ""


def _scope(paths: list) -> str:
    dirs = [PurePosixPath(p).parent.parts for p in paths]
    comun: list = []
    for partes in zip(*dirs):
        if len(set(partes)) != 1:
            break
        comun.append(partes[0])
    while comun and comun[-1] in GENERICAS:
        comun.pop()
    return comun[-1] if comun else ""


def borrador_commit(paths: list) -> str:
    """Conventional Commit armado de los archivos preparados (tipo y scope inferidos; Ando lo edita)."""
    paths = sorted(paths)
    if paths and all(TEST_RE.search(p) for p in paths):
        tipo = "test"
    elif paths and all(DOC_RE.search(p) for p in paths):
        tipo = "docs"
    else:
        tipo = "feat"
    scope = _scope(paths)
    que = f"actualiza {PurePosixPath(paths[0]).name}" if len(paths) == 1 else f"actualiza {len(paths)} archivos"
    titulo = f"{tipo}({scope}): {que}" if scope else f"{tipo}: {que}"
    if len(titulo) > MAX_TITULO:
        titulo = f"{tipo}: {que}"[:MAX_TITULO]
    cuerpo = [f"- {p}" for p in paths[:MAX_LISTA]]
    if len(paths) > MAX_LISTA:
        cuerpo.append(f"- y {len(paths) - MAX_LISTA} más")
    return limpiar_mensaje("\n".join([titulo, "", *cuerpo]))


def _sin_control(txt: str) -> str:
    return CONTROL_RE.sub("", (txt or "").replace("\r\n", "\n").replace("\r", "\n").replace("\t", "    "))


def limpiar_mensaje(txt: str) -> str:
    """Sin caracteres de control, título de hasta 72, línea en blanco después y a lo sumo una en blanco seguida.

    ValueError (con el motivo para Ando) si no hay título, el título es largo o el mensaje entero se pasa.
    """
    lineas = [ln.rstrip() for ln in _sin_control(txt).split("\n")]
    while lineas and not lineas[0].strip():
        lineas.pop(0)
    while lineas and not lineas[-1]:
        lineas.pop()
    if not lineas:
        raise ValueError("Falta el título del commit")
    titulo = lineas[0].strip()
    if len(titulo) > MAX_TITULO:
        raise ValueError(f"El título pasa de {MAX_TITULO} caracteres")
    cuerpo: list = []
    for ln in lineas[1:]:
        if not ln and (not cuerpo or not cuerpo[-1]):
            continue
        cuerpo.append(ln)
    out = titulo + "\n" + ("\n" + "\n".join(cuerpo) + "\n" if cuerpo else "")
    if len(out) > MAX_MENSAJE:
        raise ValueError("El mensaje es demasiado largo")
    return out


class PropuestasCommit:
    """Último mensaje propuesto por cada sesión (por claude_session_id), con vencimiento."""

    def __init__(self, ttl: float = TTL_PROPUESTA, clock: Callable[[], float] = time.monotonic):
        self.ttl = ttl
        self.clock = clock
        self._por_sesion: dict = {}

    def guardar(self, sid: str, mensaje: str) -> str:
        limpio = _sin_control(mensaje).strip()
        if not limpio:
            raise ValueError("El mensaje está vacío")
        if len(mensaje) > MAX_PROPUESTA:
            raise ValueError(f"El mensaje pasa de {MAX_PROPUESTA} caracteres")
        self._por_sesion.pop(sid, None)
        self._por_sesion[sid] = (self.clock(), limpio)
        while len(self._por_sesion) > MAX_PROPUESTAS:
            self._por_sesion.pop(next(iter(self._por_sesion)))
        return limpio

    def borrar(self, sid: str) -> None:
        self._por_sesion.pop(sid, None)

    def leer(self, sid: str) -> Optional[str]:
        hit = self._por_sesion.get(sid)
        if not hit:
            return None
        if self.clock() - hit[0] > self.ttl:
            self._por_sesion.pop(sid, None)
            return None
        return hit[1]


def texto_pedido(rama: str, paths: list) -> str:
    """Pedido a la sesión: que proponga el mensaje por MCP, sin commitear ni tocar el índice."""
    lista = " · ".join(sorted(paths)[:50])
    return ("Ando va a commitear desde Colmena lo que está preparado en tu rama. Proponé un mensaje de "
            "commit (Conventional Commits, en castellano, título de hasta 72 caracteres, cuerpo breve con el porqué) "
            "llamando a la herramienta colmena_proponer_commit. No commitees ni toques el índice vos: Ando lo revisa "
            "y commitea desde Colmena. " + bloque_datos("rama y archivos preparados", f"rama: {rama} · archivos: {lista}", 3000))
