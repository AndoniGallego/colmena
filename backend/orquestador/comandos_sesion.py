"""`/` y `!` en la caja del chat de una sesión.

`/`: comandos y skills que Claude Code ofrece en esa sesión (usuario, proyecto y plugins habilitados). Solo nombre,
descripción recortada y origen: nunca el cuerpo. Sin seguir symlinks que salgan de la carpeta que se lee.
`!`: los últimos comandos que se corrieron desde Colmena en esa carpeta (de la auditoría); nunca el historial del shell.

Límite de los plugins: se leen `skills/*/SKILL.md` y `commands/*.md` de cada plugin habilitado en `enabledPlugins` con
instalación en ~/.claude/plugins; no se leen los comandos en subcarpetas, ni los que declara un plugin.json con rutas
propias, ni los de plugins instalados por proyecto en otra carpeta."""
import asyncio
import json
import os
import posixpath
import re
import time
import unicodedata
from pathlib import Path
from typing import Awaitable, Callable, Optional

from .archivos_sesion import ubicar_sesion
from .comando_sesion import misma_carpeta
from .dominio import TraspasoError
from .redaccion import OCULTO
from .terminales import clean

MAX_DESC = 160
MAX_TOTAL = 300
MAX_POR_CARPETA = 400
MAX_CORRIDOS = 10
MAX_FRONTMATTER = 8192
MAX_SETTINGS = 1_000_000
TTL = 15.0
MAX_CACHE = 16
NOMBRE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$")
_CLAVE = re.compile(r"^(name|description)\s*:\s*(.*)$")
_BLOQUE = re.compile(r"^[>|][+-]?\d*$")


_SECRETOS = re.compile(
    r"(?:^|[\s;&|(])-{0,2}[\w-]*(?:PASS|PW|PWD|TOKEN|SECRET|KEY)[\w-]*="
    r"|(?:^|[\s;&|(])-{0,2}(?:[\w-]*_)?AUTH(?:_[\w-]*)?="
    r"|\s--(?:token|api-key|apikey|secret|auth-token|password|passwd)(?:\s+|=)\S"
    r"|\b(?:docker|podman)\s+login\b[^|;&]*\s-p\s+\S"
    r"|\bhelm\s+registry\s+login\b[^|;&]*\s-p\s+\S"
    r"|\bredis-cli\b[^|;&]*\s-a\s+\S"
    r"|_authToken"
    r"|\b(?:authorization|cookie|x-[\w-]*(?:token|key))\s*:"
    r"|\bmysql(?:dump|admin)?\b[^|;&]*\s-p\S"
    r"|://[^\s/:@]+:[^\s/@]+@",
    re.I,
)


def _carpeta_auditada(cwd: str) -> str:
    """La carpeta como la guarda la auditoría (normalizada y recortada), para comparar igual de los dos lados."""
    return clean(posixpath.normpath(cwd), 200) if cwd else ""


def _limpio(texto: str, largo: int) -> str:
    sin = "".join(c for c in texto if unicodedata.category(c) not in ("Cc", "Cf", "Zl", "Zp") or c in "\t\n")
    return re.sub(r"\s+", " ", sin).strip()[:largo]


def _valor(v: str) -> str:
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        v = v[1:-1]
    return v


def frontmatter(texto: str) -> dict:
    """`name` y `description` del frontmatter; entiende comillas y los bloques `>` y `|`."""
    lineas = texto[:MAX_FRONTMATTER].replace("\r\n", "\n").split("\n")
    if not lineas or lineas[0].strip() != "---":
        return {}
    fin = next((j for j in range(1, len(lineas)) if lineas[j].strip() == "---"), None)
    if fin is None:
        return {}
    lineas = lineas[:fin + 1]
    out: dict = {}
    i = 1
    while i < len(lineas) and lineas[i].strip() != "---":
        m = _CLAVE.match(lineas[i])
        i += 1
        if not m:
            continue
        clave, valor = m.group(1), m.group(2).strip()
        if _BLOQUE.match(valor):
            partes = []
            while i < len(lineas) and (not lineas[i].strip() or lineas[i][:1] in " \t") and lineas[i].strip() != "---":
                partes.append(lineas[i].strip())
                i += 1
            valor = " ".join(p for p in partes if p)
        out[clave] = _valor(valor)
    return out


def _leer_cabecera(path: str) -> str:
    try:
        with open(path, "rb") as f:
            return f.read(MAX_FRONTMATTER).decode("utf-8", errors="replace")
    except OSError:
        return ""


def _adentro(raiz_real: str, path: str) -> Optional[str]:
    """La ruta real del archivo si es un archivo normal que queda dentro de la carpeta, con symlinks resueltos."""
    real = os.path.realpath(path)
    if real.startswith(raiz_real.rstrip("/") + "/") and os.path.isfile(real):
        return real
    return None


def _entrada(nombre_def: str, real: str, origen: str, prefijo: str = "") -> Optional[dict]:
    datos = frontmatter(_leer_cabecera(real))
    nombre = _limpio(datos.get("name") or "", 64) or nombre_def
    if not NOMBRE.match(nombre) or ":" in nombre:
        nombre = nombre_def
    if prefijo:
        nombre = f"{prefijo}:{nombre}"
    if not NOMBRE.match(nombre):
        return None
    return {"nombre": nombre, "descripcion": _limpio(datos.get("description") or "", MAX_DESC), "origen": origen}


def _carpeta(base: str, origen: str, prefijo: str = "", limite: str = "") -> list:
    """`base` es una carpeta `.claude` o la raíz de un plugin: skills/*/SKILL.md y commands/*.md."""
    out: list = []
    try:
        raiz = os.path.realpath(base)
    except OSError:
        return out
    if limite and not (raiz == limite or raiz.startswith(limite.rstrip("/") + "/")):
        return out
    skills = os.path.join(raiz, "skills")
    if os.path.isdir(skills) and os.path.realpath(skills).startswith(raiz.rstrip("/") + "/"):
        try:
            nombres = sorted(os.listdir(skills))[:MAX_POR_CARPETA]
        except OSError:
            nombres = []
        for n in nombres:
            if n.startswith(".") or not NOMBRE.match(n):
                continue
            real = _adentro(raiz, os.path.join(skills, n, "SKILL.md"))
            e = _entrada(n, real, origen, prefijo) if real else None
            if e:
                out.append(e)
    comandos = os.path.join(raiz, "commands")
    if os.path.isdir(comandos) and os.path.realpath(comandos).startswith(raiz.rstrip("/") + "/"):
        try:
            nombres = sorted(os.listdir(comandos))[:MAX_POR_CARPETA]
        except OSError:
            nombres = []
        for n in nombres:
            if not n.endswith(".md") or n.startswith("."):
                continue
            base_n = n[:-3]
            if not NOMBRE.match(base_n):
                continue
            real = _adentro(raiz, os.path.join(comandos, n))
            e = _entrada(base_n, real, origen, prefijo) if real else None
            if e:
                # El nombre de un comando es el del archivo, no el de un `name` del frontmatter.
                e["nombre"] = f"{prefijo}:{base_n}" if prefijo else base_n
                out.append(e)
    return out


def _json(path: str) -> dict:
    try:
        if os.path.getsize(path) > MAX_SETTINGS:
            return {}
        with open(path, "rb") as f:
            datos = json.loads(f.read().decode("utf-8", errors="replace"))
        return datos if isinstance(datos, dict) else {}
    except (OSError, ValueError):
        return {}


def _plugins(home: str, cwd: str) -> list:
    estado = os.path.join(home, ".claude")
    habilitados = _json(os.path.join(estado, "settings.json")).get("enabledPlugins")
    instalados = _json(os.path.join(estado, "plugins", "installed_plugins.json")).get("plugins")
    if not isinstance(habilitados, dict) or not isinstance(instalados, dict):
        return []
    permitido = os.path.realpath(os.path.join(estado, "plugins"))
    out: list = []
    for clave in sorted(k for k, v in habilitados.items() if v is True and isinstance(k, str) and k in instalados):
        nombre = clave.split("@", 1)[0]
        if not NOMBRE.match(nombre):
            continue
        entradas = [e for e in instalados[clave] if isinstance(e, dict)] if isinstance(instalados[clave], list) else []
        validas = [e for e in entradas if e.get("scope") in (None, "user")
                   or (e.get("scope") == "project" and misma_carpeta(str(e.get("projectPath") or ""), cwd))]
        ruta = validas[-1].get("installPath") if validas else None
        if not isinstance(ruta, str) or not ruta.startswith("/"):
            continue
        real = os.path.realpath(ruta)
        if not real.startswith(permitido.rstrip("/") + "/") or not os.path.isdir(real):
            continue
        out.extend(_carpeta(real, "plugin", nombre))
    return out


def _juntar(home: str, cwd: str) -> dict:
    fuentes = []
    if cwd:
        fuentes.append(_carpeta(os.path.join(cwd, ".claude"), "proyecto", limite=os.path.realpath(cwd)))
    fuentes.append(_carpeta(os.path.join(home, ".claude"), "usuario"))
    fuentes.append(_plugins(home, cwd))
    vistos: set = set()
    out: list = []
    for fuente in fuentes:
        for e in fuente:
            if e["nombre"] not in vistos:
                vistos.add(e["nombre"])
                out.append(e)
    return {"comandos": out[:MAX_TOTAL], "recortado": len(out) > MAX_TOTAL}


class _Cache:
    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self.clock = clock
        self._d: dict = {}

    def get(self, clave):
        hit = self._d.get(clave)
        return hit[1] if hit and self.clock() - hit[0] < TTL else None

    def put(self, clave, valor) -> None:
        self._d[clave] = (self.clock(), valor)
        while len(self._d) > MAX_CACHE:
            self._d.pop(next(iter(self._d)))


async def listar(home: str, cwd: str, cache: Optional[_Cache] = None) -> dict:
    if not isinstance(cwd, str) or not cwd.startswith("/") or len(cwd) > 500:
        raise TraspasoError(404, "No sé en qué carpeta está esa sesión")
    clave = (home, os.path.normpath(cwd))
    hit = cache.get(clave) if cache else None
    if hit is None:
        hit = await asyncio.to_thread(_juntar, home, clave[1])
        if cache:
            cache.put(clave, hit)
    return hit


async def corridos(audit, cwd: str) -> list:
    """Los últimos `!` corridos desde Colmena en esa carpeta: más recientes primero, sin repetir, sin los que tenían secretos."""
    if not isinstance(cwd, str) or not cwd.startswith("/"):
        return []

    destino = _carpeta_auditada(cwd)

    def sirve(e: dict) -> bool:
        c = e.get("comando")
        return (e.get("accion") == "comando_libre" and e.get("ok") is True and isinstance(c, str) and bool(c)
                and OCULTO not in c and not _SECRETOS.search(c) and _carpeta_auditada(str(e.get("cwd") or "")) == destino)

    vistos: set = set()
    out: list = []
    for e in await asyncio.to_thread(audit.buscar, sirve, 400):
        if e["comando"] not in vistos:
            vistos.add(e["comando"])
            out.append(e["comando"])
        if len(out) >= MAX_CORRIDOS:
            break
    return out


class ComandosSesionService:
    def __init__(self, board: Callable[[], Awaitable[Optional[dict]]], audit, protected_panes: Callable[[], set] = set,
                 protected_workspaces: Optional[list] = None, home: Optional[Path] = None):
        self.board = board
        self.audit = audit
        self.protected_panes = protected_panes
        self.protected = {w.strip().casefold() for w in (protected_workspaces or []) if isinstance(w, str)}
        self.home = home or Path.home()
        self.cache = _Cache()

    async def disponibles(self, pane_id: str) -> dict:
        agent = await ubicar_sesion(self.board, pane_id, self.protected_panes, self.protected)
        return await listar(str(self.home), agent.get("cwd") or "", cache=self.cache)

    async def historial(self, pane_id: str) -> dict:
        agent = await ubicar_sesion(self.board, pane_id, self.protected_panes, self.protected)
        return {"comandos": await corridos(self.audit, agent.get("cwd") or "")}
