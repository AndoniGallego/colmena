"""Guarda las pantallas de diálogos que el parser no reconoce, para armar fixtures reales después."""
import hashlib
import logging
import os
import re
import stat
import time
from collections import deque
from pathlib import Path
from typing import Callable, Optional

from .dialogo import screen_tail
from .redaccion import OCULTO, redactar

log = logging.getLogger(__name__)

LINEAS = 60
ANCHO_MINIMO = 40
# `CLAVE=valor` en un comando o en un archivo de variables: el redactor general solo conoce nombres como *_KEY o *_TOKEN.
_ASIGNACION = re.compile(r"(?<![\w$])([A-Z][A-Z0-9_]{2,})=(\"[^\"]*\"|'[^']*'|\S+)")
_BORDE = re.compile(r"^\s*[─╌]+\s*$")


def _unir_cortadas(lineas: list) -> list:
    """Une con la siguiente las líneas que la terminal cortó por ancho.

    El ancho sale de los bordes `─` del diálogo, que ocupan toda la pantalla; sin borde no se une nada.
    """
    ancho = max((len(l) for l in lineas if _BORDE.match(l)), default=0)
    if ancho < ANCHO_MINIMO:
        return lineas
    out: list = []
    pegar = False
    for linea in lineas:
        if pegar and out:
            out[-1] += linea.lstrip()
        else:
            out.append(linea)
        pegar = len(linea) == ancho and not _BORDE.match(linea)
    return out


def redactar_pantalla(pantalla: str) -> str:
    texto = redactar("\n".join(_unir_cortadas(screen_tail(pantalla, LINEAS).split("\n"))))
    return _ASIGNACION.sub(lambda m: m.group(0) if OCULTO in m.group(2) else f"{m.group(1)}={OCULTO}", texto)


class GuardaDesconocidos:
    """La dedup es en memoria (huellas de las últimas pantallas): tras reiniciar Colmena puede repetir una."""

    def __init__(self, directorio: Path, max_archivos: int = 20, max_bytes: int = 16_000,
                 wall: Callable[[], float] = time.time) -> None:
        self.directorio = Path(directorio)
        self.max_archivos = max_archivos
        self.max_bytes = max_bytes
        self._wall = wall
        self._vistas: deque = deque(maxlen=max_archivos)
        self._serie = 0

    def guardar(self, pantalla: str, razon: str, version: Optional[str]) -> Optional[Path]:
        """Ruta del archivo nuevo; None si ya se guardó esa pantalla o si no se pudo escribir (queda en el log).

        Escribe a disco: llamarlo fuera del event loop.
        """
        cuerpo = redactar_pantalla(pantalla)
        huella = hashlib.sha256(cuerpo.encode()).hexdigest()
        if huella in self._vistas:
            return None
        cabecera = f"# Claude Code {version or 'desconocida'} · {razon}\n"
        datos = self._recortar(cabecera, cuerpo)
        try:
            self._preparar_carpeta()
            ruta = self._escribir(datos)
            self._podar()
        except OSError as exc:
            log.warning("no pude guardar la pantalla del diálogo desconocido en %s: %s", self.directorio, exc)
            return None
        self._vistas.append(huella)
        return ruta

    def _preparar_carpeta(self) -> None:
        self.directorio.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Sin seguir symlinks: si la carpeta es un enlace, no se toca lo que hay del otro lado.
        if stat.S_ISLNK(os.lstat(self.directorio).st_mode):
            raise OSError(f"{self.directorio} es un enlace simbólico")
        fd = os.open(self.directorio, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0))
        try:
            os.fchmod(fd, 0o700)
        finally:
            os.close(fd)

    def _recortar(self, cabecera: str, cuerpo: str) -> bytes:
        datos = cuerpo.encode()
        libre = self.max_bytes - len(cabecera.encode())
        if len(datos) > libre:
            # Se queda con el final: el diálogo va siempre al fondo de la pantalla.
            datos = datos[len(datos) - libre:].decode("utf-8", "ignore").encode()
        return cabecera.encode() + datos

    def _escribir(self, datos: bytes) -> Path:
        self._serie += 1
        nombre = time.strftime("%Y%m%d-%H%M%S", time.gmtime(self._wall())) + f"-{os.getpid()}-{self._serie:04d}.txt"
        ruta = self.directorio / nombre
        fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o600)
        with os.fdopen(fd, "wb") as fh:
            fh.write(datos)
        return ruta

    def _podar(self) -> None:
        archivos = sorted((p for p in self.directorio.iterdir() if p.is_file() and p.suffix == ".txt"),
                          key=lambda p: (p.stat().st_mtime_ns, p.name))
        for viejo in archivos[:max(0, len(archivos) - self.max_archivos)]:
            viejo.unlink(missing_ok=True)
