"""Papelera de descartes: lo que Ando descarta en Cambios se guarda antes de tocar el repo, para poder deshacerlo.

Cada entrada vive en `<raiz>/<hash-del-repo>/<id>.patch` (el parche del worktree tal cual, en bytes) +
`<id>.json` (repo, rama, head, rutas, sesión) + `<id>.d/` con los archivos nuevos que se movieron (nunca se borran).
Vence a los 7 días o cuando la papelera de un repo pasa los 50 MB: se van las más viejas, pero nunca por tamaño
una de menos de 24 h (preferimos ocupar disco a perder trabajo).
"""
import errno
import hashlib
import json
import os
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Callable, Optional

MAX_DIAS = 7
MAX_BYTES = 50 * 1024 * 1024
PROTEGIDA_SEG = 86400
INTENTOS_ID = 5
ID_RE = re.compile(r"\A[0-9]{10}-[0-9a-f]{12}\Z")
ARCHIVO_RE = re.compile(r"\A[0-9]{1,4}\Z")


class IdInvalido(ValueError):
    """Un id de papelera que no tiene la forma esperada (podría intentar salir de la carpeta)."""


def nombre_entrada(ts: float, sufijo: str) -> str:
    return f"{int(ts):010d}-{sufijo}"


def id_valido(eid) -> bool:
    return isinstance(eid, str) and bool(ID_RE.match(eid))


def vencidas(entradas: list, ahora: float, max_dias: int = MAX_DIAS, max_bytes: int = MAX_BYTES) -> list:
    """Ids a borrar: las de más de `max_dias` y, si el resto pasa `max_bytes`, las más viejas de más de 24 h."""
    limite = ahora - max_dias * 86400
    fuera = [e["id"] for e in entradas if e["ts"] < limite]
    vivas = [e for e in entradas if e["ts"] >= limite]
    total = sum(e.get("bytes", 0) for e in vivas)
    for e in sorted((e for e in vivas if e["ts"] < ahora - PROTEGIDA_SEG), key=lambda e: e["ts"]):
        if total <= max_bytes:
            break
        fuera.append(e["id"])
        total -= e.get("bytes", 0)
    return fuera


def _peso(p: Path) -> int:
    try:
        if p.is_dir():
            return sum(f.stat().st_size for f in p.rglob("*") if f.is_file())
        return p.stat().st_size
    except OSError:
        return 0


class Papelera:
    def __init__(self, raiz: Path, reloj: Optional[Callable[[], float]] = None,
                 max_dias: int = MAX_DIAS, max_bytes: int = MAX_BYTES):
        self.raiz = Path(raiz)
        self.reloj = reloj or time.time
        self.max_dias = max_dias
        self.max_bytes = max_bytes

    def carpeta(self, top: str) -> Path:
        return self.raiz / hashlib.sha256(top.encode(errors="surrogateescape")).hexdigest()[:16]

    def _rutas(self, top: str, eid: str) -> tuple:
        if not id_valido(eid):
            raise IdInvalido(eid)
        c = self.carpeta(top)
        return c / f"{eid}.json", c / f"{eid}.patch", c / f"{eid}.d"

    def guardar(self, top: str, meta: dict, parche: bytes) -> str:
        """Escribe el parche y la ficha (con fsync). Si algo falla no queda nada a medias: OSError.

        No purga: la limpieza la corre quien tiene el candado del repo, después de mover los archivos nuevos.
        Si el id ya existe se prueba otro; nunca se toca lo que no creó esta llamada.
        """
        ts = self.reloj()
        self.carpeta(top).mkdir(parents=True, exist_ok=True, mode=0o700)
        for _ in range(INTENTOS_ID):
            eid = nombre_entrada(ts, secrets.token_hex(6))
            js, pa, d = self._rutas(top, eid)
            if js.exists() or pa.exists():
                continue
            try:
                d.mkdir(mode=0o700)
            except FileExistsError:
                continue
            creados: list = []
            try:
                for ruta, datos in ((pa, parche),
                                    (js, json.dumps({**meta, "id": eid, "ts": ts, "repo": top}).encode())):
                    with open(ruta, "xb") as fh:
                        creados.append(ruta)
                        fh.write(datos)
                        fh.flush()
                        os.fsync(fh.fileno())
            except OSError:
                for f in creados:
                    f.unlink(missing_ok=True)
                shutil.rmtree(d, ignore_errors=True)
                raise
            return eid
        raise FileExistsError(errno.EEXIST, "no encontré un id libre en la papelera")

    def mover_adentro(self, top: str, eid: str, archivo: str, origen: Path) -> None:
        _, _, d = self._rutas(top, eid)
        if not ARCHIVO_RE.match(archivo):
            raise IdInvalido(archivo)
        shutil.move(str(origen), str(d / archivo))

    def mover_afuera(self, top: str, eid: str, archivo: str, destino: Path) -> None:
        _, _, d = self._rutas(top, eid)
        if not ARCHIVO_RE.match(archivo):
            raise IdInvalido(archivo)
        _mover_sin_pisar(d / archivo, Path(destino))

    def tiene(self, top: str, eid: str, archivo: str) -> bool:
        _, _, d = self._rutas(top, eid)
        return bool(ARCHIVO_RE.match(archivo)) and (d / archivo).is_file() and not (d / archivo).is_symlink()

    def leer(self, top: str, eid: str) -> Optional[dict]:
        """Ficha + parche de una entrada de este repo; None si no está. IdInvalido si el id no tiene forma."""
        js, pa, _ = self._rutas(top, eid)
        try:
            meta = json.loads(js.read_text(encoding="utf-8"))
            parche = pa.read_bytes()
        except (OSError, ValueError):
            return None
        if not isinstance(meta, dict) or meta.get("repo") != top or meta.get("id") != eid:
            return None
        return {**meta, "parche": parche}

    def _entradas(self, top: str) -> list:
        c = self.carpeta(top)
        out = []
        try:
            fichas = list(c.glob("*.json"))
        except OSError:
            return []
        for js in fichas:
            eid = js.stem
            if not id_valido(eid):
                continue
            try:
                meta = json.loads(js.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if not isinstance(meta, dict) or meta.get("repo") != top:
                continue
            peso = _peso(js) + _peso(c / f"{eid}.patch") + _peso(c / f"{eid}.d")
            out.append({**meta, "id": eid, "ts": float(meta.get("ts") or 0), "bytes": peso})
        return sorted(out, key=lambda e: e["ts"], reverse=True)

    def limpiar(self, top: str, conservar: str = "") -> list:
        """Borra las vencidas y devuelve sus fichas (para auditar). Llamarla con el candado del repo tomado."""
        entradas = self._entradas(top)
        fuera = set(vencidas(entradas, self.reloj(), self.max_dias, self.max_bytes)) - {conservar}
        purgadas = [e for e in entradas if e["id"] in fuera]
        for e in purgadas:
            self.borrar(top, e["id"])
        return purgadas

    def listar(self, top: str) -> list:
        """Solo lee: no purga (eso va con el candado, en `limpiar`)."""
        return self._entradas(top)

    def borrar(self, top: str, eid: str) -> None:
        self._quitar(*self._rutas(top, eid))

    @staticmethod
    def _quitar(js: Path, pa: Path, d: Path) -> None:
        for f in (js, pa):
            try:
                f.unlink()
            except OSError:
                pass
        shutil.rmtree(d, ignore_errors=True)


def _mover_sin_pisar(origen: Path, destino: Path) -> None:
    """Mueve sin pisar nunca un destino que exista (FileExistsError), también entre discos distintos."""
    try:
        os.link(origen, destino)
    except OSError as exc:
        if exc.errno != errno.EXDEV:
            raise
        tmp = destino.parent / f".colmena-papelera-{secrets.token_hex(6)}"
        shutil.copy2(origen, tmp)
        try:
            os.link(tmp, destino)
        finally:
            os.unlink(tmp)
    os.unlink(origen)
