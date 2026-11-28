"""Qué cambió una sesión: rama, base, commits y archivos (solo lectura, sin fetch, git blindado).

La lista viaja sin diffs; el diff de cada archivo se pide aparte y solo si está en la lista recién calculada.
"""
import fnmatch
import hashlib
import os
import re
import time
from pathlib import Path
from typing import Callable, Optional

from . import git_seguro

GIT_TIMEOUT = 10.0
MAX_COMMITS = 50
MAX_ARCHIVOS = 1000
MAX_SIN_SEGUIMIENTO = 300
MAX_DIFF = 200_000
MAX_LECTURA = 1_000_000
CACHE_TTL = 5.0
CACHE_MAX = 50
VACIO_ARBOL = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
CANDIDATAS_FIJAS = ("develop", "origin/develop", "main", "origin/main", "master", "origin/master")
SHA_RE = re.compile(r"^[0-9a-f]{7,40}$")
ORIGIN_RE = re.compile(r"^origin/[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$")
GENERADOS_NOMBRE = ("package-lock.json", "pnpm-lock.yaml", "uv.lock", "yarn.lock", "composer.lock",
                    "Cargo.lock", "poetry.lock", "Gemfile.lock")
GENERADOS_PATRON = ("*.lock", "*.min.js", "*.min.css", "*.map")
SUBMODULO = "160000"
SIN_BASE = "No encontré la rama base: muestro solo lo sin commitear"
NO_QUISO = "git no quiso leer este repo"
FIN = "--end-of-options"
# Partial clone, remotos con programa propio o config ilegible: no se lee, y se dice sin jerga.
RARA = "Este repo usa una configuración de git que Colmena no lee por seguridad"


class AlcanceInvalido(ValueError):
    """Base o alcance que no salen de las listas que calculó el servidor."""


async def _git(cwd: str, *args: str, extra: tuple = ()) -> Optional[bytes]:
    return await git_seguro.correr_git(cwd, list(args), extra=extra, timeout=GIT_TIMEOUT)


def _txt(raw: Optional[bytes]) -> str:
    return (raw or b"").decode(errors="replace").strip()


def _tokens(raw: Optional[bytes]) -> list:
    return (raw or b"").decode(errors="replace").split("\0")


def _hay_git(cwd: str) -> bool:
    """¿Hay un `.git` en la carpeta o en alguna de arriba? (git falló igual: dueño ajeno, `.git` roto...)."""
    for d in (Path(cwd), *Path(cwd).parents):
        if os.path.lexists(d / ".git"):
            return True
    return False


def _ref(nombre: str) -> str:
    return f"refs/remotes/{nombre}" if nombre.startswith("origin/") else f"refs/heads/{nombre}"


def recortar_en_hunk(diff: str, tope: int) -> tuple:
    """Corta en el último hunk entero que entra; si ni el primero entra, en la última línea entera."""
    if len(diff) <= tope:
        return diff, False
    corte = diff.rfind("\n@@", 0, tope)
    if corte > 0:
        return diff[:corte + 1], True
    corte = diff.rfind("\n", 0, tope)
    return (diff[:corte + 1] if corte > 0 else ""), True


def _generados_de_atributos(top: str) -> list:
    """Patrones con `linguist-generated` del `.gitattributes` de la raíz, leído como texto."""
    try:
        archivo = Path(top) / ".gitattributes"
        if archivo.is_symlink() or not archivo.is_file():
            return []
        texto = archivo.read_text(errors="replace")[:100_000]
    except OSError:
        return []
    out = []
    for linea in texto.splitlines():
        partes = linea.split()
        if len(partes) < 2 or partes[0].startswith("#"):
            continue
        if any(a in ("linguist-generated", "linguist-generated=true") for a in partes[1:]):
            out.append(partes[0])
    return out


def _coincide(path: str, patron: str) -> bool:
    patron = patron.lstrip("/")
    if "/" not in patron:
        return fnmatch.fnmatch(path.rsplit("/", 1)[-1], patron)
    if patron.endswith("/**"):
        return path.startswith(patron[:-3] + "/")
    return fnmatch.fnmatch(path, patron)


def es_generado(path: str, atributos: list) -> bool:
    nombre = path.rsplit("/", 1)[-1]
    if nombre in GENERADOS_NOMBRE or any(fnmatch.fnmatch(nombre, p) for p in GENERADOS_PATRON):
        return True
    return any(_coincide(path, p) for p in atributos)


def _leer_nuevo(top: str, path: str) -> tuple:
    """(bytes, binario) de un archivo sin seguimiento: sin symlinks y con la ruta real dentro del repo."""
    raiz = Path(top).resolve()
    archivo = Path(top) / path
    try:
        if archivo.is_symlink() or not archivo.is_file():
            return b"", False
        real = archivo.resolve()
        if raiz not in real.parents:
            return b"", False
        with real.open("rb") as fh:
            crudo = fh.read(MAX_LECTURA)
    except OSError:
        return b"", False
    if b"\0" in crudo[:8000]:
        return b"", True
    return crudo, False


def _sellos(top: str, estado_crudo: bytes) -> bytes:
    """Tamaño y fecha de los archivos sin guardar: un archivo ya modificado que se vuelve a tocar cambia la firma."""
    out = []
    for ent in _tokens(estado_crudo)[:MAX_ARCHIVOS]:
        if len(ent) < 4:
            continue
        try:
            st = os.lstat(os.path.join(top, ent[3:]))
            out.append(f"{st.st_size}:{st.st_mtime_ns}")
        except OSError:
            out.append("-")
    return "|".join(out).encode()


class CambiosService:
    def __init__(self, ttl: float = CACHE_TTL, clock: Callable[[], float] = time.monotonic,
                 bases_get: Optional[Callable[[str], Optional[str]]] = None, max_diff: int = MAX_DIFF,
                 max_archivos: int = MAX_ARCHIVOS, max_sin_seguimiento: int = MAX_SIN_SEGUIMIENTO):
        self.ttl = ttl
        self.clock = clock
        self.bases_get = bases_get
        self.max_diff = max_diff
        self.max_archivos = max_archivos
        self.max_sin_seguimiento = max_sin_seguimiento
        self._cache: dict = {}

    # ---------- API ----------
    async def cambios(self, cwd: str, base: Optional[str] = None, alcance: str = "todo",
                      refrescar: bool = False) -> dict:
        out, _ = await self._lista(cwd, base, alcance, refrescar)
        return out

    async def firma(self, cwd: str, base: Optional[str] = None, alcance: str = "todo") -> str:
        ctx = await self._contexto(cwd, base, alcance)
        return ctx.get("firma", "") if ctx else ""

    async def archivo(self, cwd: str, path: str, base: Optional[str] = None, alcance: str = "todo") -> dict:
        """Diff de un archivo de la lista; KeyError si no está entre los cambios."""
        out, meta = await self._lista(cwd, base, alcance, False)
        item = (meta or {}).get("items", {}).get(path)
        if not item:
            raise KeyError(path)
        top = meta["top"]
        diff = ""
        if item.get("_nuevo"):
            crudo, _ = _leer_nuevo(top, path)
            if crudo:
                lineas = crudo.decode(errors="replace").splitlines()
                diff = f"@@ -0,0 +1,{len(lineas)} @@\n" + "".join(f"+{ln}\n" for ln in lineas)
        elif not item["binario"] and item["estado"] != "S":
            rango = [meta["desde"]] + ([meta["hasta"]] if meta["hasta"] else [])
            rutas = [item["viejo"], path] if item.get("viejo") else [path]
            crudo = (await _git(top, "diff", "-M", "-U3", "--ignore-submodules=dirty", FIN, *rango, "--", *rutas,
                                extra=meta["extra"]) or b"").decode(errors="replace")
            diff = crudo[crudo.find("@@"):] if "@@" in crudo else ""
        diff, truncado = recortar_en_hunk(diff, self.max_diff)
        return {"path": path, "diff": diff, "truncado": truncado, "head": out["head"]}

    async def repo_principal(self, cwd: str) -> str:
        """Ruta real del repo principal (`--git-common-dir`): sus worktrees comparten la base elegida."""
        if not cwd or not Path(cwd).is_absolute() or not Path(cwd).is_dir():
            return ""
        top = _txt(await _git(cwd, "rev-parse", "--show-toplevel"))
        if not top:
            return ""
        comun = _txt(await _git(top, "rev-parse", "--git-common-dir"))
        return str((Path(top) / comun).resolve()) if comun else ""

    # ---------- armado ----------
    async def _lista(self, cwd: str, base: Optional[str], alcance: str, refrescar: bool) -> tuple:
        clave = (cwd, base, alcance)
        now = self.clock()
        hit = self._cache.get(clave)
        if hit and not refrescar and now - hit[0] < self.ttl:
            return hit[1], hit[2]
        out, meta = await self._armar(cwd, base, alcance)
        self._cache[clave] = (now, out, meta)
        while len(self._cache) > CACHE_MAX:
            self._cache.pop(next(iter(self._cache)))
        return out, meta

    async def _candidatas(self, g, rama: str) -> list:
        nombres = []
        origin = _txt(await g("symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"))
        if ORIGIN_RE.match(origin):
            nombres.append(origin)
        nombres += [n for n in CANDIDATAS_FIJAS if n not in nombres]
        # La rama actual y su upstream del mismo nombre (origin/<rama>) darían cero cambios. Un upstream con
        # otro nombre (feature/x creada desde origin/develop) es justamente la base: ese queda.
        upstream = _txt(await g("rev-parse", "--verify", "--quiet", "--symbolic-full-name", FIN, "@{upstream}"))
        if not (upstream.startswith("refs/remotes/") and upstream[len("refs/remotes/"):].split("/", 1)[1:] == [rama]):
            upstream = ""
        out = []
        for nombre in nombres:
            ref = _ref(nombre)
            if nombre == rama or ref == upstream:
                continue
            sha = _txt(await g("rev-parse", "--verify", "--quiet", FIN, f"{ref}^{{commit}}"))
            if not sha:
                continue
            propios = _txt(await g("rev-list", "--count", FIN, f"{ref}..HEAD"))
            ajenos = _txt(await g("rev-list", "--count", FIN, f"HEAD..{ref}"))
            out.append({"nombre": nombre, "ref": ref, "propios": int(propios or 0), "ajenos": int(ajenos or 0),
                        "sha": sha})
        return out

    async def _contexto(self, cwd: str, base: Optional[str], alcance: str) -> Optional[dict]:
        """Repo, base y alcance ya validados, con el rango del diff; None si no es un repo."""
        if not cwd or not Path(cwd).is_absolute() or not Path(cwd).is_dir():
            return None
        top = _txt(await _git(cwd, "rev-parse", "--show-toplevel"))
        if not top:
            return {"no_quiso": True} if _hay_git(cwd) else None
        try:
            extra = tuple(await git_seguro.filtros(top, GIT_TIMEOUT))
        except git_seguro.ConfigRara:
            return {"rara": True}

        async def g(*args: str) -> Optional[bytes]:
            return await _git(top, *args, extra=extra)

        head = _txt(await g("rev-parse", "--verify", "--quiet", FIN, "HEAD^{commit}"))
        rama = _txt(await g("symbolic-ref", "--short", "-q", "HEAD"))
        if head and not rama:
            rama = "HEAD suelto"
        candidatas = await self._candidatas(g, rama) if head else []
        por_nombre = {c["nombre"]: c for c in candidatas}
        if base is not None and base not in por_nombre:
            raise AlcanceInvalido("Esa base no está entre las candidatas")
        # La más cercana: menos commits propios; a igual cantidad, la que menos trae que HEAD no tiene
        # (si también empatan, la primera de la lista).
        automatica = min(candidatas, key=lambda c: (c["propios"], c["ajenos"])) if candidatas else None
        elegida, auto = None, True
        if base is not None:
            elegida, auto = por_nombre[base], False
        elif self.bases_get and candidatas:
            guardada = self.bases_get(await self.repo_principal(top))
            if guardada in por_nombre:
                elegida, auto = por_nombre[guardada], False
        if elegida is None:
            elegida = automatica

        aviso = ""
        mb = ""
        if elegida:
            mb = _txt(await g("merge-base", FIN, elegida["ref"], "HEAD"))
            if not mb:
                elegida = None
        commits: list = []
        total = 0
        if elegida:
            rango = f"{elegida['ref']}..HEAD"
            total = elegida["propios"]
            log = _txt(await g("log", f"-n{MAX_COMMITS}", "--format=%H%x09%h%x09%s", FIN, rango, "--"))
            for linea in log.splitlines():
                completo, _, resto = linea.partition("\t")
                corto, _, titulo = resto.partition("\t")
                commits.append({"sha": corto, "titulo": titulo, "_completo": completo})

        if alcance not in ("todo", "sin_commitear") and not alcance.startswith("commit:"):
            raise AlcanceInvalido("Alcance desconocido")
        desde, hasta, con_nuevos = "", "", True
        if alcance.startswith("commit:"):
            sha = alcance[len("commit:"):]
            completo = next((c["_completo"] for c in commits if SHA_RE.match(sha)
                             and (c["sha"] == sha or c["_completo"] == sha)), "")
            if not completo:
                raise AlcanceInvalido("Ese commit no está en la lista")
            padre = _txt(await g("rev-parse", "--verify", "--quiet", FIN, f"{completo}^1"))
            desde, hasta, con_nuevos = padre or VACIO_ARBOL, completo, False
        elif alcance == "todo" and elegida:
            desde = mb
        else:
            if alcance == "todo" and head:
                aviso = SIN_BASE
            alcance = "sin_commitear"
            desde = head or VACIO_ARBOL

        estado_crudo = await g("status", "--porcelain", "-z", "-uall", "--ignore-submodules=dirty") or b""
        firma = hashlib.sha256(b"\0".join([head.encode(), estado_crudo, (elegida or {}).get("sha", "").encode(),
                                          alcance.encode(), _sellos(top, estado_crudo)])).hexdigest()[:20]
        return {"top": top, "extra": extra, "g": g, "head": head, "rama": rama, "candidatas": candidatas,
                "elegida": elegida, "auto": auto, "automatica": automatica, "commits": commits, "total": total, "alcance": alcance,
                "desde": desde, "hasta": hasta, "con_nuevos": con_nuevos, "estado": estado_crudo,
                "firma": firma, "aviso": aviso}

    async def _armar(self, cwd: str, base: Optional[str], alcance: str) -> tuple:
        vacio = {"repo": False, "rama": "", "head": "", "base": "", "base_auto": True, "base_automatica": "",
                 "base_candidatas": [],
                 "alcance": alcance, "commits": [], "commits_total": 0, "sin_guardar": 0, "archivos": [],
                 "archivos_total": 0, "sin_seguimiento_total": 0, "firma": "", "aviso": ""}
        ctx = await self._contexto(cwd, base, alcance)
        if ctx is None:
            return vacio, None
        if ctx.get("no_quiso"):
            return {**vacio, "aviso": NO_QUISO}, None
        if ctx.get("rara"):
            return {**vacio, "aviso": RARA}, None
        g, top = ctx["g"], ctx["top"]
        rango = [ctx["desde"]] + ([ctx["hasta"]] if ctx["hasta"] else [])

        archivos: dict = {}
        raw = _tokens(await g("diff", "-M", "--raw", "--no-abbrev", "-z", "--ignore-submodules=dirty", FIN, *rango,
                              "--"))
        i = 0
        while i < len(raw):
            meta = raw[i]
            if not meta.startswith(":"):
                i += 1
                continue
            campos = meta[1:].split(" ")
            letra = (campos[4] if len(campos) > 4 else "M")[:1] or "M"
            item: dict = {"estado": letra, "adds": 0, "dels": 0, "binario": False}
            if letra in "RC" and i + 2 < len(raw):
                item["viejo"], path = raw[i + 1], raw[i + 2]
                i += 3
            else:
                path = raw[i + 1] if i + 1 < len(raw) else ""
                i += 2
            if not path:
                continue
            if SUBMODULO in campos[:2]:
                a, b = campos[2][:7], campos[3][:7]
                item["estado"] = "S"
                item["submodulo"] = f"de {a} a {b}" if set(b) != {"0"} else f"de {a} a otro commit"
            archivos[path] = item
        nums = _tokens(await g("diff", "-M", "--numstat", "-z", "--ignore-submodules=dirty", FIN, *rango, "--"))
        i = 0
        while i < len(nums):
            partes = nums[i].split("\t", 2)
            if len(partes) < 3:
                i += 1
                continue
            if partes[2] == "":
                path = nums[i + 2] if i + 2 < len(nums) else ""
                i += 3
            else:
                path = partes[2]
                i += 1
            a = archivos.get(path)
            if a is None or a["estado"] == "S":
                continue
            a["binario"] = partes[0] == "-"
            if not a["binario"]:
                a["adds"], a["dels"] = int(partes[0] or 0), int(partes[1] or 0)

        sin_guardar = 0
        untracked: list = []
        estado = _tokens(ctx["estado"])
        i = 0
        while i < len(estado):
            ent = estado[i]
            i += 1
            if len(ent) < 4:
                continue
            sin_guardar += 1
            if ent[0] in "RC":
                i += 1
            if ent[:2] == "??":
                untracked.append(ent[3:])
        untracked.sort()
        sin_seguimiento_total = len(untracked) if ctx["con_nuevos"] else 0
        if ctx["con_nuevos"]:
            for path in untracked[:self.max_sin_seguimiento]:
                if path in archivos:
                    continue
                crudo, binario = _leer_nuevo(top, path)
                archivos[path] = {"estado": "A", "adds": crudo.count(b"\n") + (0 if crudo.endswith(b"\n") or not crudo else 1),
                                  "dels": 0, "binario": binario, "_nuevo": True}

        atributos = _generados_de_atributos(top)
        lista = []
        items: dict = {}
        for path in sorted(archivos):
            a = archivos[path]
            fila = {"path": path, "estado": a["estado"], "adds": a["adds"], "dels": a["dels"],
                    "binario": a["binario"], "generado": es_generado(path, atributos)}
            if a.get("viejo"):
                fila["viejo"] = a["viejo"]
            if a.get("submodulo"):
                fila["submodulo"] = a["submodulo"]
            items[path] = {**fila, "_nuevo": a.get("_nuevo", False)}
            lista.append(fila)
        archivos_total = len(lista) + max(0, sin_seguimiento_total - self.max_sin_seguimiento)
        lista = lista[:self.max_archivos]
        items = {f["path"]: items[f["path"]] for f in lista}

        avisos = [ctx["aviso"]] if ctx["aviso"] else []
        if sin_seguimiento_total > self.max_sin_seguimiento:
            avisos.append(f"Hay {sin_seguimiento_total} archivos nuevos sin seguimiento; ¿falta un .gitignore?")
        elegida = ctx["elegida"]
        out = {
            "repo": True, "rama": ctx["rama"], "head": ctx["head"][:7],
            "base": elegida["nombre"] if elegida else "", "base_auto": ctx["auto"],
            "base_automatica": ctx["automatica"]["nombre"] if ctx["automatica"] else "",
            "base_candidatas": [{"nombre": c["nombre"], "ref": c["ref"], "propios": c["propios"]}
                                for c in ctx["candidatas"]],
            "alcance": ctx["alcance"],
            "commits": [{"sha": c["sha"], "titulo": c["titulo"]} for c in ctx["commits"]],
            "commits_total": ctx["total"], "sin_guardar": sin_guardar, "archivos": lista,
            "archivos_total": archivos_total, "sin_seguimiento_total": sin_seguimiento_total,
            "firma": ctx["firma"], "aviso": " · ".join(avisos),
        }
        meta = {"top": top, "extra": ctx["extra"], "desde": ctx["desde"], "hasta": ctx["hasta"], "items": items}
        return out, meta
