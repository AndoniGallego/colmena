"""Índice de un repo de sesión: leer qué está preparado, preparar y sacar por archivo o por hunk, y commitear.

Toda escritura pasa por `git_escritura` (allowlist cerrada) y arranca recalculando el estado: si la firma que
trae el cliente no coincide, la sesión siguió trabajando y no se toca nada. Las rutas tienen que estar en la lista
recién calculada y los parches los arma el servidor a partir de ids de hunk.
"""
import asyncio
import hashlib
import logging
import os
import stat
import time
from pathlib import Path
from typing import Callable, Optional

from . import git_escritura, git_seguro, hunks
from .commit_mensaje import bloqueo_commit, limpiar_mensaje, rama_protegida
from .papelera_git import id_valido

log = logging.getLogger(__name__)

GIT_TIMEOUT = 10.0
MAX_ARCHIVOS = 1000
MAX_DIFF = 400_000
MAX_LECTURA = 200_000
FIN = "--end-of-options"
SUBMODULO = "160000"
SYMLINK = "120000"
SIGUIO = "La sesión siguió trabajando: actualizá y volvé a elegir"
OCUPADO = "La sesión está usando git: reintentá en un momento"
NO_ESTA = "Ese archivo ya no está en la lista: actualizá"
RARA = "Este repo usa una configuración de git que Colmena no lee por seguridad"
FUERA = "El repo de esta carpeta empieza más arriba, fuera de las carpetas permitidas: Colmena no lo toca"
NO_REPO = "Esta carpeta no es un repo git que Colmena pueda tocar"
# El diff que se vuelve parche tiene que salir siempre igual, diga lo que diga la config del repo.
DIFF_FIJO = ("-c", "diff.suppressBlankEmpty=false", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false",
             "-c", "diff.relative=false", "-c", "diff.interHunkContext=0")
EN_CURSO = (("MERGE_HEAD", "merge"), ("rebase-merge", "rebase"), ("rebase-apply", "rebase"),
            ("CHERRY_PICK_HEAD", "cherry-pick"), ("REVERT_HEAD", "revert"), ("BISECT_LOG", "bisect"))
PRECOMMIT = (".pre-commit-config.yaml", ".husky", "lefthook.yml", ".lefthook.yml")
LADOS = ("staged", "unstaged", "nuevos")
SOLO_MUESTRA = "Ese archivo Colmena solo lo muestra (enlace o submódulo)"
NO_ENCAJA = "No se puede deshacer: la sesión cambió esas líneas después. Sigue en la papelera"
MAX_DESCARTE = 20 * 1024 * 1024


class IndiceError(Exception):
    def __init__(self, status: int, detalle: str):
        super().__init__(detalle)
        self.status = status
        self.detalle = detalle


def _txt(raw: Optional[bytes]) -> str:
    return (raw or b"").decode(errors="replace").strip()


def parsear_estado(crudo: bytes) -> tuple:
    """(staged, unstaged, nuevos, conflictos) desde `status --porcelain=v2 -z --no-renames`."""
    staged, unstaged, nuevos = {}, {}, {}
    conflictos = False
    for ent in crudo.decode(errors="replace").split("\0"):
        if ent.startswith("1 "):
            partes = ent.split(" ", 8)
            if len(partes) < 9:
                continue
            _, xy, sub, m_h, m_i, m_w, _h, _i, path = partes
            solo = sub.startswith("S") or SUBMODULO in (m_h, m_i, m_w) or SYMLINK in (m_h, m_i, m_w)
            if xy[0] != ".":
                staged[path] = {"path": path, "estado": xy[0], "solo_lectura": solo}
            if xy[1] != ".":
                unstaged[path] = {"path": path, "estado": xy[1], "solo_lectura": solo}
        elif ent.startswith("u "):
            conflictos = True
        elif ent.startswith("? "):
            path = ent[2:]
            nuevos[path] = {"path": path, "estado": "A", "solo_lectura": False}
    return staged, unstaged, nuevos, conflictos


def _numstat(crudo: Optional[bytes], items: dict) -> None:
    for fila in (crudo or b"").decode(errors="replace").split("\0"):
        partes = fila.split("\t", 2)
        if len(partes) < 3 or partes[2] not in items:
            continue
        it = items[partes[2]]
        it["binario"] = partes[0] == "-"
        if not it["binario"]:
            it["adds"], it["dels"] = int(partes[0] or 0), int(partes[1] or 0)


def _leer(top: str, path: str) -> tuple:
    """(bytes, binario, es_symlink) de un archivo del worktree, sin salir del repo."""
    archivo = Path(top) / path
    try:
        if archivo.is_symlink():
            return b"", False, True
        real = archivo.resolve()
        if Path(top).resolve() not in real.parents or not real.is_file():
            return b"", False, False
        with real.open("rb") as fh:
            crudo = fh.read(MAX_LECTURA)
    except OSError:
        return b"", False, False
    return crudo, b"\0" in crudo[:8000], False


class IndiceService:
    def __init__(self, auditoria: Optional[Callable[[dict], None]] = None, papelera=None,
                 max_archivos: int = MAX_ARCHIVOS, permitida: Optional[Callable[[str], bool]] = None):
        self.auditoria = auditoria
        # La raíz del repo (no solo la carpeta de la sesión) tiene que estar entre las permitidas.
        self.permitida = permitida
        self.papelera = papelera
        self.max_archivos = max_archivos
        self._locks: dict = {}

    # ---------- lectura ----------
    async def _ctx(self, cwd: str) -> Optional[dict]:
        if not cwd or not Path(cwd).is_absolute() or not Path(cwd).is_dir():
            return None
        top = _txt(await git_seguro.correr_git(cwd, ["rev-parse", "--show-toplevel"], timeout=GIT_TIMEOUT))
        if not top:
            return None
        if not git_escritura.dentro(top, cwd):
            return {"rara": True}
        if self.permitida is not None and not self.permitida(os.path.realpath(top)):
            return {"fuera": True}
        try:
            extra = tuple(await git_seguro.filtros(top, GIT_TIMEOUT))
        except git_seguro.ConfigRara:
            return {"rara": True}

        async def g(*args: str, mas: tuple = ()) -> Optional[bytes]:
            return await git_seguro.correr_git(top, list(args), extra=extra + mas, timeout=GIT_TIMEOUT)

        head = _txt(await g("rev-parse", "--verify", "--quiet", FIN, "HEAD^{commit}"))
        rama = _txt(await g("symbolic-ref", "--short", "-q", "HEAD"))
        origin = _txt(await g("symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"))
        en_curso = []
        args = [x for nombre, _ in EN_CURSO for x in ("--git-path", nombre)]
        rutas = _txt(await g("rev-parse", *args)).split("\n")
        for (_, que), ruta in zip(EN_CURSO, rutas):
            if ruta and os.path.lexists(Path(top) / ruta) and que not in en_curso:
                en_curso.append(que)
        email = _txt(await g("config", "--get-regexp", r"^user\.email$"))
        crudo = await g("status", "--porcelain=v2", "-z", "-uall", "--no-renames", "--ignore-submodules=dirty")
        if crudo is None:
            return {"rara": True}
        staged, unstaged, nuevos, conflictos = parsear_estado(crudo)
        if conflictos and "merge" not in en_curso:
            en_curso.append("merge")
        for lista in (staged, unstaged, nuevos):
            for it in lista.values():
                it.update({"adds": 0, "dels": 0, "binario": False})
        _numstat(await g("diff", "--cached", "--numstat", "-z", "--no-renames", "--"), staged)
        _numstat(await g("diff", "--numstat", "-z", "--no-renames", "--"), unstaged)
        sellos = []
        for path in sorted(set(unstaged) | set(nuevos)):
            try:
                st = os.lstat(os.path.join(top, path))
                sellos.append(f"{st.st_size}:{st.st_mtime_ns}")
            except OSError:
                sellos.append("-")
        for path, it in list(nuevos.items())[:self.max_archivos]:
            crudo_nuevo, binario, link = _leer(top, path)
            it["binario"] = binario
            it["solo_lectura"] = link
            if not binario and not link:
                it["adds"] = crudo_nuevo.count(b"\n") + (0 if crudo_nuevo.endswith(b"\n") or not crudo_nuevo else 1)
        firma = hashlib.sha256(b"\0".join([head.encode(), rama.encode(), crudo, "|".join(sellos).encode()])
                               ).hexdigest()[:20]
        return {"top": top, "extra": extra, "g": g, "head": head, "rama": rama, "origin": origin,
                "en_curso": en_curso, "email": email.split(" ", 1)[1] if " " in email else "",
                "staged": staged, "unstaged": unstaged, "nuevos": nuevos, "firma": firma}

    def _lista(self, items: dict) -> list:
        return [items[p] for p in sorted(items)][:self.max_archivos]

    async def estado(self, cwd: str) -> dict:
        ctx = await self._ctx(cwd)
        if ctx is None:
            return {"repo": False, "aviso": ""}
        if ctx.get("rara") or ctx.get("fuera"):
            return {"repo": False, "aviso": FUERA if ctx.get("fuera") else RARA}
        protegida = bool(ctx["rama"]) and rama_protegida(ctx["rama"], ctx["origin"])
        bloqueo = bloqueo_commit({"rama": ctx["rama"], "en_curso": ctx["en_curso"], "preparados": len(ctx["staged"]),
                                  "email": ctx["email"]})
        return {"repo": True, "aviso": "", "rama": ctx["rama"] or "HEAD suelto", "head": ctx["head"][:7],
                "protegida": protegida, "bloqueo": bloqueo, "en_curso": ctx["en_curso"], "firma": ctx["firma"],
                "staged": self._lista(ctx["staged"]), "unstaged": self._lista(ctx["unstaged"]),
                "nuevos": self._lista(ctx["nuevos"]),
                "tiene_precommit": any(os.path.lexists(Path(ctx["top"]) / n) for n in PRECOMMIT)}

    async def _diff(self, ctx: dict, path: str, lado: str) -> tuple:
        """(texto, utf8): solo un diff UTF-8 estricto se parte en hunks; si no, el texto es para mirar."""
        args = ["diff", *(["--cached"] if lado == "staged" else []), "--no-renames", "-U3", "--src-prefix=a/",
                "--dst-prefix=b/", "--ignore-submodules=dirty", "--", path]
        crudo = await ctx["g"](*args, mas=DIFF_FIJO) or b""
        try:
            return crudo.decode("utf-8"), True
        except UnicodeDecodeError:
            return crudo.decode("utf-8", errors="replace"), False

    def _item(self, ctx: dict, path: str, lado: str) -> dict:
        if lado not in LADOS or not git_escritura.ruta_valida(path):
            raise IndiceError(409, NO_ESTA)
        it = ctx[lado].get(path)
        if not it:
            raise IndiceError(409, NO_ESTA)
        return it

    @staticmethod
    def _por_hunk(it: dict, diff: str, utf8: bool) -> bool:
        return (utf8 and not it["solo_lectura"] and not it["binario"] and it["estado"] == "M"
                and len(diff) <= MAX_DIFF and hunks.por_hunk(diff))

    async def archivo(self, cwd: str, path: str, lado: str) -> dict:
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            raise IndiceError(404, "Esta carpeta no es un repo git que Colmena pueda tocar")
        try:
            it = self._item(ctx, path, lado)
        except IndiceError:
            raise IndiceError(404, NO_ESTA)
        base = {"path": path, "lado": lado, "binario": it["binario"], "solo_lectura": it["solo_lectura"],
                "firma": ctx["firma"]}
        if lado == "nuevos":
            crudo, binario, _ = _leer(ctx["top"], path)
            lineas = [] if binario else ["+" + ln for ln in crudo.decode(errors="replace").splitlines()]
            vista = [{"id": "", "encabezado": f"@@ -0,0 +1,{len(lineas)} @@", "lineas": lineas, "adds": len(lineas),
                      "dels": 0}] if lineas else []
            return {**base, "nuevo": True, "por_hunk": False, "hunks": vista, "truncado": len(crudo) >= MAX_LECTURA}
        diff, utf8 = ("", True) if it["solo_lectura"] or it["binario"] else await self._diff(ctx, path, lado)
        _, hs = hunks.partir(diff[:MAX_DIFF])
        return {**base, "nuevo": False, "por_hunk": self._por_hunk(it, diff, utf8), "hunks": [h.vista() for h in hs],
                "truncado": len(diff) > MAX_DIFF}

    # ---------- escritura ----------
    def _lock(self, top: str) -> asyncio.Lock:
        if top not in self._locks:
            self._locks[top] = asyncio.Lock()
        return self._locks[top]

    async def _ctx_escritura(self, cwd: str, firma: str) -> dict:
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            raise IndiceError(400, NO_REPO)
        if not firma or firma != ctx["firma"]:
            raise IndiceError(409, SIGUIO)
        return ctx

    async def _git(self, ctx: dict, args: list, rutas=frozenset(), entrada: bytes = b"") -> bytes:
        res = await git_escritura.correr(ctx["top"], args, frozenset(rutas), extra=ctx["extra"], entrada=entrada)
        if res.ocupado:
            raise IndiceError(409, OCUPADO)
        if res.rc != 0:
            log.info("git_escritura: %s falló (%s)", args[0], res.err.strip().splitlines()[-1:] or "")
            raise IndiceError(409, "git no pudo hacerlo: actualizá y volvé a probar")
        return res.out

    async def _aplicar(self, ctx: dict, path: str, lado: str, ids: list, flags: list) -> None:
        """Arma el parche con los hunks elegidos (del diff recién calculado) y lo aplica con --check antes."""
        it = ctx[lado][path]
        diff, utf8 = await self._diff(ctx, path, lado)
        if not self._por_hunk(it, diff, utf8):
            raise IndiceError(400, "Este archivo va entero, no por partes")
        cab, hs = hunks.partir(diff)
        try:
            parche = hunks.parche(cab, hs, ids, reverso="-R" in flags).encode("utf-8")
        except (KeyError, ValueError):
            raise IndiceError(409, SIGUIO)
        await self._git(ctx, ["apply", *flags, "--check", "--recount", "--whitespace=nowarn", "-"], entrada=parche)
        await self._git(ctx, ["apply", *flags, "--recount", "--whitespace=nowarn", "-"], entrada=parche)

    def _auditar(self, ctx: dict, quien: str, accion: str, rutas: list, sha: str = "", error: str = "",
                 papelera: str = "") -> None:
        if self.auditoria:
            registro = {"ts": int(time.time()), "sesion": quien, "repo": ctx["top"], "rama": ctx["rama"],
                        "accion": accion, "rutas": sorted(set(rutas)), "sha": sha}
            if error:
                registro["error"] = error
            if papelera:
                registro["papelera"] = papelera
            self.auditoria(registro)

    async def _ctx_inicial(self, cwd: str, items: list) -> dict:
        paths = [i["path"] for i in items]
        if len(set(paths)) != len(paths):
            raise IndiceError(400, "Hay archivos repetidos en el pedido")
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            raise IndiceError(400, NO_REPO)
        return ctx

    async def _escribir(self, ctx: dict, quien: str, accion: str, items: list, pasos) -> None:
        """Corre los pasos de escritura y audita siempre, también si uno falla a mitad (lo previo ya quedó)."""
        rutas = [i["path"] for i in items]
        try:
            await pasos()
        except IndiceError as exc:
            self._auditar(ctx, quien, accion, rutas, error=exc.detalle)
            raise
        self._auditar(ctx, quien, accion, rutas)

    async def preparar(self, cwd: str, firma: str, items: list, quien: str = "") -> dict:
        ctx = await self._ctx_inicial(cwd, items)
        async with self._lock(ctx["top"]):
            ctx = await self._ctx_escritura(cwd, firma)
            enteros, por_partes = [], []
            for item in items:
                path, ids = item["path"], item.get("hunks")
                lado = "unstaged" if path in ctx["unstaged"] else "nuevos"
                it = self._item(ctx, path, lado)
                if it["solo_lectura"]:
                    raise IndiceError(400, SOLO_MUESTRA)
                if ids is not None and lado == "nuevos":
                    raise IndiceError(400, "Un archivo nuevo se prepara entero")
                (enteros if ids is None else por_partes).append((path, ids))

            async def pasos():
                for path, ids in por_partes:
                    await self._aplicar(ctx, path, "unstaged", ids, ["--cached"])
                if enteros:
                    rutas = [p for p, _ in enteros]
                    await self._git(ctx, ["add", "--", *rutas], rutas)
            await self._escribir(ctx, quien, "preparar", items, pasos)
        return {"ok": True}

    async def sacar(self, cwd: str, firma: str, items: list, quien: str = "") -> dict:
        ctx = await self._ctx_inicial(cwd, items)
        async with self._lock(ctx["top"]):
            ctx = await self._ctx_escritura(cwd, firma)
            enteros, por_partes = [], []
            for item in items:
                path, ids = item["path"], item.get("hunks")
                it = self._item(ctx, path, "staged")
                if it["solo_lectura"]:
                    raise IndiceError(400, SOLO_MUESTRA)
                (enteros if ids is None else por_partes).append((path, ids))

            async def pasos():
                for path, ids in por_partes:
                    await self._aplicar(ctx, path, "staged", ids, ["--cached", "-R"])
                if enteros:
                    rutas = [p for p, _ in enteros]
                    await self._git(ctx, ["reset", "-q", "--", *rutas], rutas)
            await self._escribir(ctx, quien, "sacar", items, pasos)
        return {"ok": True}

    async def commit(self, cwd: str, firma: str, mensaje: str, confirmo_rama: Optional[str],
                     quien: str = "") -> dict:
        try:
            limpio = limpiar_mensaje(mensaje)
        except ValueError as exc:
            raise IndiceError(400, str(exc))
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            raise IndiceError(400, NO_REPO)
        async with self._lock(ctx["top"]):
            ctx = await self._ctx_escritura(cwd, firma)
            bloqueo = bloqueo_commit({"rama": ctx["rama"], "en_curso": ctx["en_curso"],
                                      "preparados": len(ctx["staged"]), "email": ctx["email"]})
            if bloqueo:
                raise IndiceError(409, bloqueo)
            if rama_protegida(ctx["rama"], ctx["origin"]) and confirmo_rama != ctx["rama"]:
                raise IndiceError(409, f"{ctx['rama']} es una rama protegida: confirmá que querés commitear ahí")
            await self._git(ctx, ["commit", "-q", "--no-verify", "--no-post-rewrite", "--cleanup=whitespace", "-F",
                                  "-"], entrada=limpio.encode())
            sha = _txt(await ctx["g"]("rev-parse", "--verify", "--quiet", FIN, "HEAD^{commit}"))
            self._auditar(ctx, quien, "commit", list(ctx["staged"]), sha)
        return {"sha": sha, "titulo": limpio.split("\n", 1)[0], "rama": ctx["rama"]}

    # ---------- descartar (siempre a la papelera) y Deshacer ----------
    async def _diff_crudo(self, ctx: dict, path: str) -> bytes:
        """El diff entero de un archivo en bytes, tal cual: sirve para cualquier codificación y para binarios."""
        args = ["diff", "--binary", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/",
                "--ignore-submodules=dirty", "--", path]
        crudo = await ctx["g"](*args, mas=DIFF_FIJO)
        if not crudo:
            raise IndiceError(409, SIGUIO)
        return crudo

    @staticmethod
    def _padre_dentro(top: str, archivo: Path) -> bool:
        """La carpeta (la más cercana que exista) de `archivo` queda dentro del repo, sin enlaces que salgan."""
        raiz = Path(top).resolve()
        padre = archivo.parent
        while not padre.exists() and padre != padre.parent:
            padre = padre.parent
        try:
            real = padre.resolve()
        except OSError:
            return False
        return real == raiz or raiz in real.parents

    def _nuevo_movible(self, ctx: dict, path: str) -> Path:
        archivo = Path(ctx["top"]) / path
        try:
            regular = stat.S_ISREG(os.lstat(archivo).st_mode)
        except OSError:
            raise IndiceError(409, SIGUIO)
        if not regular or not self._padre_dentro(ctx["top"], archivo):
            raise IndiceError(400, SOLO_MUESTRA)
        return archivo

    async def _parte_descarte(self, ctx: dict, path: str, ids: Optional[list]) -> tuple:
        """(lado, parche en bytes o el archivo nuevo a mover) de un item, sin tocar nada."""
        if path in ctx["unstaged"]:
            lado = "unstaged"
        elif path in ctx["nuevos"]:
            lado = "nuevos"
        elif path in ctx["staged"]:
            raise IndiceError(409, "Lo preparado no se descarta: sacalo de Preparados primero")
        else:
            raise IndiceError(409, NO_ESTA)
        it = self._item(ctx, path, lado)
        if it["solo_lectura"]:
            raise IndiceError(400, SOLO_MUESTRA)
        if lado == "nuevos":
            if ids is not None:
                raise IndiceError(400, "Un archivo nuevo se descarta entero")
            return lado, self._nuevo_movible(ctx, path)
        if ids is None:
            return lado, await self._diff_crudo(ctx, path)
        diff, utf8 = await self._diff(ctx, path, "unstaged")
        if not self._por_hunk(it, diff, utf8):
            raise IndiceError(400, "Este archivo va entero, no por partes")
        cab, hs = hunks.partir(diff)
        # Descartar una parte no toca los permisos: el cambio de modo queda como está.
        cab = "".join(f + "\n" for f in cab.splitlines() if not f.startswith(("old mode ", "new mode ")))
        try:
            return lado, hunks.parche(cab, hs, ids, reverso=True).encode("utf-8")
        except (KeyError, ValueError):
            raise IndiceError(409, SIGUIO)

    def _devolver(self, top: str, eid: str, movidos: list) -> bool:
        ok = True
        for archivo, destino in reversed(movidos):
            try:
                self.papelera.mover_afuera(top, eid, archivo, destino)
            except OSError:
                ok = False
        return ok

    def _regresar(self, top: str, eid: str, devueltos: list) -> bool:
        """Vuelve a meter en la papelera los nuevos que ya habían salido (un restaurar que falló a mitad)."""
        ok = True
        for archivo, destino in reversed(devueltos):
            try:
                self.papelera.mover_adentro(top, eid, archivo, destino)
            except OSError:
                ok = False
        return ok

    async def descartar(self, cwd: str, firma: str, items: list, quien: str = "") -> dict:
        """Guarda en la papelera lo que se va a descartar y recién después lo saca del worktree.

        Solo toca lo sin preparar: los cambios con seguimiento salen con `apply -R` del parche guardado y los
        archivos nuevos se mueven a la papelera (nunca se borran). Si guardar falla, no se descarta nada.
        """
        ctx = await self._ctx_inicial(cwd, items)
        if self.papelera is None:
            raise IndiceError(503, "La papelera no está disponible: no se descartó nada")
        async with self._lock(ctx["top"]):
            ctx = await self._ctx_escritura(cwd, firma)
            top = ctx["top"]
            rutas = [i["path"] for i in items]
            partes, nuevos, resumen = [], [], []
            for item in items:
                lado, cosa = await self._parte_descarte(ctx, item["path"], item.get("hunks"))
                (nuevos if lado == "nuevos" else partes).append(cosa if lado != "nuevos" else (item["path"], cosa))
                resumen.append({"path": item["path"], "hunks": len(item["hunks"]) if item.get("hunks") else None,
                                "nuevo": lado == "nuevos"})
            parche = b"".join(partes)
            if len(parche) + sum(f.stat().st_size for _, f in nuevos) > MAX_DESCARTE:
                raise IndiceError(400, "Es demasiado grande para la papelera: descartalo desde la sesión")
            meta = {"rama": ctx["rama"], "head": ctx["head"], "sid": quien, "rutas": sorted(set(rutas)),
                    "items": resumen, "nuevos": [{"path": p, "archivo": str(i)} for i, (p, _) in enumerate(nuevos)]}
            eid = ""
            try:
                if parche:
                    await self._git(ctx, ["apply", "-R", "--check", "--recount", "--whitespace=nowarn", "-"],
                                    entrada=parche)
                try:
                    eid = self.papelera.guardar(top, meta, parche)
                except OSError:
                    raise IndiceError(500, "No pude guardar en la papelera: no se descartó nada")
                movidos: list = []
                try:
                    for i, (_, archivo) in enumerate(nuevos):
                        self.papelera.mover_adentro(top, eid, str(i), archivo)
                        movidos.append((str(i), archivo))
                    if parche:
                        await self._git(ctx, ["apply", "-R", "--recount", "--whitespace=nowarn", "-"], entrada=parche)
                except (OSError, IndiceError) as exc:
                    if self._devolver(top, eid, movidos):
                        self.papelera.borrar(top, eid)
                        eid = ""
                    if isinstance(exc, IndiceError):
                        raise
                    raise IndiceError(500, "No pude mover un archivo a la papelera: no se descartó nada")
            except IndiceError as exc:
                self._auditar(ctx, quien, "descartar", rutas, error=exc.detalle, papelera=eid)
                raise
            self._auditar(ctx, quien, "descartar", rutas, papelera=eid)
            self._purgar(ctx, quien, conservar=eid)
        return {"papelera_id": eid}

    def _purgar(self, ctx: dict, quien: str, conservar: str = "") -> None:
        """Limpieza de la papelera con el candado del repo tomado; cada entrada que se va queda auditada."""
        try:
            purgadas = self.papelera.limpiar(ctx["top"], conservar=conservar)
        except OSError:
            log.warning("no pude limpiar la papelera de %s", ctx["top"], exc_info=True)
            return
        for e in purgadas:
            rutas = [r for r in e.get("rutas") or [] if isinstance(r, str)]
            self._auditar(ctx, quien, "purgar", rutas, papelera=e["id"])

    async def restaurar(self, cwd: str, eid: str, quien: str = "") -> dict:
        """Deshacer: `apply --check` + `apply` del parche guardado y los archivos nuevos de vuelta a su lugar.

        Si algo no encaja (la sesión cambió esas líneas, o el archivo nuevo volvió a aparecer) no se toca nada
        y la entrada sigue en la papelera.
        """
        if not id_valido(eid):
            raise IndiceError(400, "Ese id de papelera no es válido")
        if self.papelera is None:
            raise IndiceError(503, "La papelera no está disponible")
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            raise IndiceError(400, NO_REPO)
        top = ctx["top"]
        async with self._lock(top):
            entrada = self.papelera.leer(top, eid)
            if entrada is None:
                raise IndiceError(404, "Eso ya no está en la papelera")
            rutas = [r for r in entrada.get("rutas") or [] if isinstance(r, str)]
            try:
                destinos = []
                for n in entrada.get("nuevos") or []:
                    path, archivo = str(n.get("path") or ""), str(n.get("archivo") or "")
                    if not git_escritura.ruta_valida(path) or not self.papelera.tiene(top, eid, archivo):
                        raise IndiceError(409, "Esa entrada de la papelera está incompleta")
                    destino = Path(top) / path
                    if os.path.lexists(destino):
                        raise IndiceError(409, f"{path} volvió a aparecer: no lo piso. Sigue en la papelera")
                    if not self._padre_dentro(top, destino):
                        raise IndiceError(409, f"La carpeta de {path} ya no está dentro del repo")
                    destinos.append((archivo, destino))
                parche = entrada.get("parche") or b""
                if parche:
                    try:
                        await self._git(ctx, ["apply", "--check", "--recount", "--whitespace=nowarn", "-"],
                                        entrada=parche)
                    except IndiceError as exc:
                        if exc.detalle == OCUPADO:
                            raise
                        raise IndiceError(409, NO_ENCAJA)
                # Primero vuelven los nuevos (sin pisar nada) y el parche va al final: si algo falla, se deshace
                # lo hecho y la entrada queda entera para reintentar.
                devueltos: list = []
                try:
                    for archivo, destino in destinos:
                        try:
                            destino.parent.mkdir(parents=True, exist_ok=True)
                        except OSError:
                            carpeta = str(destino.parent.relative_to(top))
                            raise IndiceError(409, f"En el lugar de la carpeta {carpeta} hay otra cosa: no la piso. "
                                                   "Sigue en la papelera")
                        self.papelera.mover_afuera(top, eid, archivo, destino)
                        devueltos.append((archivo, destino))
                    if parche:
                        await self._git(ctx, ["apply", "--recount", "--whitespace=nowarn", "-"], entrada=parche)
                except (OSError, IndiceError) as exc:
                    if not self._regresar(top, eid, devueltos):
                        log.error("restaurar %s quedó a medias en %s", eid, top)
                    if isinstance(exc, IndiceError):
                        raise
                    if isinstance(exc, FileExistsError):
                        ruta = next((str(d.relative_to(top)) for a, d in destinos if (a, d) not in devueltos), "")
                        raise IndiceError(409, f"{ruta} volvió a aparecer: no lo piso. Sigue en la papelera")
                    raise IndiceError(500, "No pude devolver un archivo nuevo: sigue en la papelera")
            except IndiceError as exc:
                self._auditar(ctx, quien, "restaurar", rutas, error=exc.detalle, papelera=eid)
                raise
            self.papelera.borrar(top, eid)
            self._auditar(ctx, quien, "restaurar", rutas, papelera=eid)
        return {"ok": True, "rutas": rutas}

    async def papelera_lista(self, cwd: str) -> dict:
        if self.papelera is None:
            return {"entradas": []}
        ctx = await self._ctx(cwd)
        if not ctx or ctx.get("rara") or ctx.get("fuera"):
            return {"entradas": []}
        campos = ("id", "ts", "rama", "sid", "rutas", "items", "bytes")
        async with self._lock(ctx["top"]):
            self._purgar(ctx, "")
            entradas = self.papelera.listar(ctx["top"])
        return {"entradas": [{k: e.get(k) for k in campos} for e in entradas]}
