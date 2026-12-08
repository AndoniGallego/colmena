"""Nueva tarea: cada tarea trabaja en su propia copia del repo (git worktree) y su rama."""
import os
import json
import re
import secrets
import subprocess
import threading
import unicodedata
from pathlib import Path
from typing import Optional

from . import kit_trabajo
from .entornos import PUERTOS_BLOQUEADOS
from .almacen import leer_json, private_write
from .envio_sesion import linea_unica
from .mensaje import MAX_TEXT
from .dominio import PREFIJO_PEDIDO, TraspasoError

PUERTO_INICIO = 41000
PUERTO_BLOQUE = 10
PUERTO_BLOQUES = 100
MAX_SLUG = 40
PALABRAS_NOMBRE = 6
REPOS_KIT = frozenset({"orquestador"})
TICKET_RE = re.compile(r"(?<![A-Za-z0-9])([A-Z][A-Z0-9]{1,9}-\d{1,6})(?![A-Za-z0-9-])")


def slug_de(tarea: str) -> str:
    ascii_text = unicodedata.normalize("NFKD", tarea or "").encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_text).strip("-")[:MAX_SLUG].strip("-")
    return slug or "tarea"


def ticket_de(tarea: str) -> Optional[str]:
    found = TICKET_RE.search(tarea or "")
    return found.group(1) if found else None


def nombre_pestana(tarea: str) -> str:
    palabras = (tarea or "").split()[:PALABRAS_NOMBRE]
    return " ".join(palabras)[:60].strip().lstrip("-").strip() or "Tarea"


def rama_para(repo_nombre: str, tarea: str) -> str:
    ticket = ticket_de(tarea)
    if ticket:
        return f"feature/{ticket}"
    prefijo = "feature/kit-" if repo_nombre in REPOS_KIT else "feature/"
    return prefijo + slug_de(tarea)


MAX_COPIAS_POR_REPO = 3
PREFIJO_COPIA = "copia/"


def rama_copia(texto: str) -> str:
    """Rama auxiliar para trabajar aparte sobre el commit de otra sesión: copia/<slug>-<hex4>."""
    return f"{PREFIJO_COPIA}{slug_de(texto)}-{secrets.token_hex(2)}"


TICKET_ESTRICTO = re.compile(r"^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,5}$")
NOMBRE_TICKET_MAX = 60


def validar_ticket(raw: str) -> str:
    clave = (raw or "").strip().upper() if isinstance(raw, str) else ""
    if not TICKET_ESTRICTO.fullmatch(clave):
        raise TraspasoError(400, "Ese ticket no tiene forma de clave de Jira (p. ej. ABC-123)")
    return clave


def mensaje_ticket(clave: str, rama: str, nota: str, sufijo: str = "", *, ajena: bool = False) -> str:
    """`ajena`: la nota la escribió otra sesión (pedido del MCP), no Ando: va como dato con `PREFIJO_PEDIDO`."""
    texto = (f"Arrancá el ticket {clave}. Primero leelo con el agente {kit_trabajo.valor('agente_tickets')} (nunca la API de Jira directo) y "
             f"después seguí {kit_trabajo.valor('comando_flujo')} desde el principio, con sus aprobaciones. Estás en una copia del repo "
             f"solo para esta tarea, en la rama {rama}.")
    nota = linea_unica(nota, MAX_TEXT)
    if nota and ajena:
        nota = PREFIJO_PEDIDO + nota
    armado = (f"{texto} {nota}" if ajena else f"{texto} Nota de Ando: {nota}") if nota else texto
    if sufijo:
        armado = f"{armado} {sufijo}"
    if len(armado) > MAX_TEXT:
        maximo = MAX_TEXT - (len(armado) - len(nota))
        raise TraspasoError(400, f"La nota es muy larga para un ticket: máximo {maximo} caracteres")
    return armado


def mensaje_copia(rama: str, origen_nombre: str, origen_rama: str, nota: str, sufijo: str = "", *,
                  ajena: bool = False) -> str:
    """Mensaje de la sesión nacida en una copia aparte, sin ticket. `ajena`: la nota la escribió otra sesión."""
    texto = (f"Estás en una copia aparte del repo, en la rama {rama}, que nació del último commit de la sesión "
             f"«{linea_unica(origen_nombre, 80)}» (rama {linea_unica(origen_rama, 80)}): lo que esa sesión no commiteó "
             f"no viajó. Dejá tus cambios commiteados acá: la otra sesión los integra a su rama.")
    nota = linea_unica(nota, MAX_TEXT)
    if nota and ajena:
        nota = PREFIJO_PEDIDO + nota
    armado = f"{texto} {'Tarea: ' if not ajena else ''}{nota}" if nota else texto
    if sufijo:
        armado = f"{armado} {sufijo}"
    if len(armado) > MAX_TEXT:
        maximo = MAX_TEXT - (len(armado) - len(nota))
        raise TraspasoError(400, f"La tarea es muy larga para una copia: máximo {maximo} caracteres")
    return armado


def nombre_ticket(clave: str, nota: str) -> str:
    resto = nombre_pestana(linea_unica(nota, 300)) if linea_unica(nota, 300) else ""
    return f"{clave} · {resto}"[:NOMBRE_TICKET_MAX].rstrip() if resto else clave


RAMA_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$")
GIT_TIMEOUT = 30.0
_GIT_ENV = {"GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"}


def validar_rama(rama: str) -> str:
    malo = (not isinstance(rama, str) or not RAMA_RE.fullmatch(rama) or ".." in rama or "//" in rama
            or rama.endswith(("/", ".", ".lock")) or rama == "@"
            or any(seg.startswith(".") or seg.endswith(".lock") for seg in rama.split("/")))
    if malo:
        raise TraspasoError(400, "Ese nombre de rama no sirve: usá letras, números, guiones y barras")
    return rama


def _entorno_git() -> dict:
    return {**os.environ, **_GIT_ENV}


def _git(cwd: str, *args: str, ok: tuple = (0,)) -> subprocess.CompletedProcess:
    """git sin shell, sin red ni preguntas, con tope de tiempo."""
    try:
        res = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, timeout=GIT_TIMEOUT,
                             env=_entorno_git(), stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise TraspasoError(503, "Git no respondió: no hice nada") from exc
    if res.returncode not in ok:
        raise TraspasoError(409, (res.stderr or res.stdout or "git falló").strip().splitlines()[-1][:200])
    return res


def diff_con_tope(repo: str, base: str, tope: int) -> tuple[bytes, bool]:
    """`git diff <base>...HEAD` sin shell, leyendo como mucho `tope` bytes. Devuelve (datos, si se cortó).

    La base la valida quien llama (sin guion inicial y existente); igual va antes de `--`."""
    argv = ["git", "--no-pager", "diff", "--no-color", "--no-ext-diff", "--no-textconv", f"{base}...HEAD", "--"]
    try:
        proc = subprocess.Popen(argv, cwd=repo, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, env=_entorno_git())
    except OSError as exc:
        raise TraspasoError(503, "Git no respondió: no hice nada") from exc
    try:
        datos = proc.stdout.read(tope + 1)
    finally:
        proc.stdout.close()
        try:
            rc = proc.wait(timeout=GIT_TIMEOUT)
        except subprocess.TimeoutExpired:
            proc.kill()
            rc = proc.wait()
    cortado = len(datos) > tope
    if not cortado and rc != 0:
        raise TraspasoError(503, "Git no respondió: no hice nada")
    return datos[:tope], cortado


def _existe(repo: str, ref: str) -> bool:
    return _git(repo, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}", ok=(0, 1)).returncode == 0


def rama_existe(repo: str, rama: str) -> bool:
    return _git(repo, "show-ref", "--verify", "--quiet", f"refs/heads/{rama}", ok=(0, 1)).returncode == 0


def es_raiz_repo(ruta: str) -> bool:
    return os.path.isdir(ruta) and os.path.exists(os.path.join(ruta, ".git"))


def base_por_defecto(repo: str) -> str:
    """Rama por defecto del repo sin tocar la red: origin/HEAD, si no main, master o la actual."""
    res = _git(repo, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD", ok=(0, 1))
    remota = res.stdout.strip()
    if res.returncode == 0 and remota and _existe(repo, remota):
        return remota
    for nombre in ("main", "master"):
        if _existe(repo, f"refs/heads/{nombre}"):
            return nombre
    return "HEAD"


def ruta_libre(repo: str, slug: str) -> str:
    base = repo.rstrip(os.sep)
    candidata, n = f"{base}-{slug}", 1
    while os.path.lexists(candidata):
        n += 1
        candidata = f"{base}-{slug}-{n}"
    return candidata


def crear_worktree(repo: str, rama: str, ruta: str, base: str) -> None:
    validar_rama(rama)
    if _git(repo, "show-ref", "--verify", "--quiet", f"refs/heads/{rama}", ok=(0, 1)).returncode == 0:
        raise TraspasoError(409, "Esa rama ya existe: elegí otro nombre en «Más opciones»")
    if os.path.lexists(ruta):
        raise TraspasoError(409, "Esa carpeta ya existe")
    _git(repo, "worktree", "add", "--no-track", "-b", rama, ruta, base)


def quitar_recien_creado(repo: str, rama: str, ruta: str, base: str) -> None:
    """Deshace un crear_worktree cuya sesión no abrió. Solo borra la rama si sigue sin commits propios."""
    _git(repo, "worktree", "remove", ruta, ok=(0, 128))
    if _existe(repo, f"refs/heads/{rama}") and _git(repo, "rev-parse", f"refs/heads/{rama}").stdout == \
            _git(repo, "rev-parse", base).stdout:
        _git(repo, "branch", "-D", rama, ok=(0, 1))


_CLAVES_INT = ("puerto", "puertos")
_CLAVES_STR = ("origen_rama", "origen_pane", "origen_nombre", "origen_session_id")


def _es_int(valor) -> bool:
    return isinstance(valor, int) and not isinstance(valor, bool)


def _normalizada(entrada: dict) -> dict:
    out = {k: entrada[k] for k in ("ruta", "repo", "rama", "base")}
    out.update({k: entrada[k] for k in _CLAVES_INT if _es_int(entrada.get(k))})
    out.update({k: entrada[k] for k in _CLAVES_STR if isinstance(entrada.get(k), str) and entrada[k]})
    return out


class Worktrees:
    """Registro de las copias que creó Colmena (json privado en el directorio de datos)."""

    ARCHIVO = "nueva-tarea-worktrees.json"

    def __init__(self, directory):
        self.path = Path(directory) / self.ARCHIVO
        self._lock = threading.Lock()

    def todas(self) -> list:
        data = leer_json(self.path, dict, tragar_oserror=True)
        items = data.get("copias") if data else None
        claves = ("ruta", "repo", "rama", "base")
        validas = [e for e in items or [] if isinstance(e, dict) and all(isinstance(e.get(k), str) for k in claves)]
        return [{k: v for k, v in e.items()
                 if (k in ("ruta", "repo", "rama", "base")) or (k in _CLAVES_INT and _es_int(v))
                 or (k in _CLAVES_STR and isinstance(v, str))} for e in validas]

    def _guardar(self, items: list) -> None:
        private_write(self.path, json.dumps({"v": 1, "copias": items}, ensure_ascii=False))

    def rutas(self) -> list:
        return [e["ruta"] for e in self.todas()]

    def get(self, ruta: str):
        return next((e for e in self.todas() if e["ruta"] == ruta), None)

    def agregar(self, entrada: dict) -> None:
        with self._lock:
            items = [e for e in self.todas() if e["ruta"] != entrada["ruta"]]
            self._guardar([*items, _normalizada(entrada)])

    def reservar(self, entrada: dict, pedir_puerto: bool, bloqueados=frozenset()) -> Optional[int]:
        """Registra la copia y, si se pide, le reserva el bloque de puertos libre más bajo (todo bajo el lock)."""
        with self._lock:
            items = [e for e in self.todas() if e["ruta"] != entrada["ruta"]]
            nueva = _normalizada({k: v for k, v in entrada.items() if k != "puerto"})
            puerto = None
            if pedir_puerto:
                usados = {e["puerto"] for e in items if "puerto" in e}
                vedados = PUERTOS_BLOQUEADOS | set(bloqueados)
                puerto = next((ini for ini in range(PUERTO_INICIO, PUERTO_INICIO + PUERTO_BLOQUE * PUERTO_BLOQUES,
                                                    PUERTO_BLOQUE)
                               if ini not in usados and not vedados & set(range(ini, ini + PUERTO_BLOQUE))), None)
                if puerto is None:
                    raise TraspasoError(409, "No quedan puertos libres: borrá copias viejas")
                nueva["puerto"] = puerto
            self._guardar([*items, nueva])
            return puerto

    def quitar(self, ruta: str) -> None:
        with self._lock:
            self._guardar([e for e in self.todas() if e["ruta"] != ruta])


def _bases(entrada: dict) -> list:
    base = entrada["base"]
    local = base.split("/", 1)[1] if base.startswith("origin/") else None
    origen = entrada.get("origen_rama")
    return [base, *([local] if local else []), *([f"refs/heads/{origen}"] if origen else [])]


def estado_copia(entrada: dict) -> dict:
    """Si la copia se puede borrar sin perder trabajo: sin cambios sin guardar y rama integrada en la base."""
    ruta, repo, rama = entrada["ruta"], entrada["repo"], entrada["rama"]
    if not os.path.isdir(ruta):
        return {"borrable": False, "olvidable": True, "motivo": "La copia ya no está"}
    if _git(ruta, "status", "--porcelain").stdout.strip():
        return {"borrable": False, "motivo": "Tiene cambios sin guardar"}
    for base in _bases(entrada):
        if _existe(repo, base) and _git(repo, "merge-base", "--is-ancestor", f"refs/heads/{rama}", base,
                                        ok=(0, 1)).returncode == 0:
            return {"borrable": True, "motivo": ""}
    return {"borrable": False, "motivo": "La rama no está mergeada"}


def borrar_copia(entrada: dict) -> None:
    """Quita la carpeta de la copia (nunca con --force) y deja la rama. Falla si el estado no es borrable."""
    estado = estado_copia(entrada)
    if not estado["borrable"] and not estado.get("olvidable"):
        raise TraspasoError(409, estado["motivo"])
    repo, rama = entrada["repo"], entrada["rama"]
    if estado.get("olvidable"):
        # La carpeta ya no está: solo se limpia el rastro de git. La rama se conserva salvo que no tenga nada propio.
        _git(repo, "worktree", "prune", ok=(0, 1))
    else:
        _git(repo, "worktree", "remove", entrada["ruta"])
    # Una rama auxiliar copia/ sin commits propios (la punta sigue en la base) no guarda nada; las demás y las
    # que tienen commits quedan siempre.
    if rama.startswith(PREFIJO_COPIA) and _existe(repo, f"refs/heads/{rama}") and _existe(repo, entrada["base"]) and \
            _git(repo, "rev-parse", f"refs/heads/{rama}").stdout == _git(repo, "rev-parse", entrada["base"]).stdout:
        _git(repo, "branch", "-D", rama, ok=(0, 1))


def copias_vivas(worktrees: "Worktrees", repo: str) -> int:
    """Copias `copia/` del repo cuya carpeta sigue en pie: las borradas a mano no cuentan para el tope."""
    return sum(1 for e in worktrees.todas()
               if e["repo"] == repo and e["rama"].startswith(PREFIJO_COPIA) and os.path.isdir(e["ruta"]))


def cabeza_de(cwd: str, repo: str) -> dict:
    """HEAD y rama de la carpeta de una sesión, solo si es una copia (o la raíz) de `repo`. Nunca confía en una
    ruta mandada por una sesión: el que llama saca `cwd` del tablero."""
    if not isinstance(cwd, str) or not cwd.startswith("/") or not os.path.isdir(cwd):
        raise TraspasoError(400, "No encuentro la carpeta de esa sesión")
    comun = lambda d: os.path.realpath(_git(d, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout)
    if comun(cwd) != comun(repo):
        raise TraspasoError(400, "Esa sesión no está trabajando en este repo")
    rama = _git(cwd, "symbolic-ref", "--short", "--quiet", "HEAD", ok=(0, 1)).stdout.strip()
    if not rama:
        raise TraspasoError(400, "Esa sesión no está parada en una rama: no hay de dónde partir")
    return {"head": _git(cwd, "rev-parse", "HEAD").stdout.strip(), "rama": rama}


SUFIJO_MAX = 400
_LOCKS = {"uv.lock": "uv sync", "package-lock.json": "npm ci", "pnpm-lock.yaml": "pnpm install --frozen-lockfile"}


def sufijo_dependencias(repo: str, base: str) -> str:
    """Si la base trae lockfiles, avisa que la copia no tiene las dependencias instaladas. No corre nada."""
    listado = _git(repo, "ls-tree", "-r", "--name-only", base).stdout.splitlines()
    cmds: list = []
    for ruta in listado:
        partes = ruta.split("/")
        if partes[-1] in _LOCKS and len(partes) <= 3 and "node_modules" not in partes:
            cmd = _LOCKS[partes[-1]]
            if len(partes) > 1:
                cmd += f" en {'/'.join(partes[:-1])}"
            if cmd not in cmds:
                cmds.append(cmd)
    if not cmds:
        return ""
    while True:
        lista = " / ".join(f"`{c}`" for c in cmds)
        texto = f"Las dependencias no están instaladas en la copia: instalalas ({lista}) antes de correr tests."
        if len(texto) <= SUFIJO_MAX or len(cmds) <= 1:
            return texto[:SUFIJO_MAX]
        cmds.pop()


def _worktree_de_rama(repo: str, rama: str) -> Optional[str]:
    ruta = None
    for linea in _git(repo, "worktree", "list", "--porcelain").stdout.splitlines():
        if linea.startswith("worktree "):
            ruta = linea[len("worktree "):]
        elif linea == f"branch refs/heads/{rama}" and ruta and os.path.isdir(ruta):
            return os.path.realpath(ruta)
    return None


def copia_de_rama(repo: str, rama: str) -> dict:
    """Dónde abrir una sesión en la rama de un MR: la copia que ya la tiene ({"carpeta"}) o la remota de la que crear
    una ({"base": "origin/<rama>"}). Trae la rama de origin; sin red alcanza con la que ya estaba bajada."""
    validar_rama(rama)
    _git(repo, "fetch", "--quiet", "origin", f"+refs/heads/{rama}:refs/remotes/origin/{rama}", ok=(0, 1, 128))
    carpeta = _worktree_de_rama(repo, rama)
    if carpeta:
        return {"carpeta": carpeta}
    if not _existe(repo, f"refs/remotes/origin/{rama}") and not _existe(repo, f"refs/heads/{rama}"):
        raise TraspasoError(409, f"No encuentro la rama {rama} en origin")
    return {"base": f"origin/{rama}"}


def crear_worktree_rama(repo: str, rama: str, ruta: str) -> None:
    """Copia en la rama de un MR: la local si ya existe; si no, una nueva que sigue a origin/<rama>."""
    validar_rama(rama)
    if os.path.lexists(ruta):
        raise TraspasoError(409, "Esa carpeta ya existe")
    if _existe(repo, f"refs/heads/{rama}"):
        if _existe(repo, f"refs/remotes/origin/{rama}") and _git(
                repo, "merge-base", "--is-ancestor", f"refs/heads/{rama}", f"refs/remotes/origin/{rama}",
                ok=(0, 1)).returncode == 0:
            _git(repo, "branch", "-f", rama, f"refs/remotes/origin/{rama}")
        _git(repo, "worktree", "add", ruta, rama)
    else:
        _git(repo, "worktree", "add", "--track", "-b", rama, ruta, f"origin/{rama}")
