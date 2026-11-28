"""Archivos JSON de `data/`: escritura atómica privada y lectura con una sola política ante archivos rotos.

Política (decisión de Ando): un archivo que no se puede parsear, o cuyo JSON no es del tipo esperado, se aparta
como `<nombre>.roto-<fecha>`, se loguea un warning y el store arranca vacío. Los datos no se pierden y el
archivo roto no se pisa en el próximo guardado.
"""
import json
import logging
import os
import secrets
from datetime import datetime
from pathlib import Path
from typing import Optional

log = logging.getLogger(__name__)


def private_write(path: Path, text: str) -> None:
    tmp = path.with_name(f"{path.name}.{secrets.token_hex(6)}.tmp")
    try:
        fd = os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
        try:
            dir_fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(dir_fd)
            finally:
                os.close(dir_fd)
        except OSError:
            pass
    except Exception:
        if tmp.exists():
            try:
                os.unlink(tmp)
            except OSError:
                pass
        raise


def apartar_roto(path: Path, motivo: str) -> None:
    """Renombra `path` a `<nombre>.roto-<fecha>` (con sufijo si ya existe) y lo deja logueado."""
    sello = datetime.now().strftime("%Y%m%d-%H%M%S")
    destino = path.with_name(f"{path.name}.roto-{sello}")
    sufijo = 2
    while destino.exists():
        destino = path.with_name(f"{path.name}.roto-{sello}-{sufijo}")
        sufijo += 1
    try:
        os.replace(path, destino)
    except OSError as exc:
        log.warning("%s: %s; no pude apartar el archivo: %s", path.name, motivo, exc)
        return
    log.warning("%s: %s; lo aparté en %s y arranco vacío", path.name, motivo, destino.name)


def leer_json(path: Path, forma: Optional[type] = None, *, tragar_oserror: bool = False):
    """El JSON de `path`, o None si no existe o está roto.

    `forma` es el tipo de nivel superior esperado (`dict`, `list`...); otro tipo cuenta como roto.
    Roto (no parsea o forma inesperada): se aparta con `apartar_roto` y devuelve None.
    Si no se puede leer (permisos, EIO, es una carpeta) el OSError se propaga: devolver "vacío" haría
    que el próximo guardado pise un archivo que existe (en VapidKeys, regenerar claves rompe las
    suscripciones). Solo opta por tragarlo (`tragar_oserror=True`: warning y None, sin tocar el archivo)
    un store que arranca vacío a propósito.
    """
    try:
        texto = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None
    except OSError as exc:
        if not tragar_oserror:
            if exc.filename is None and exc.errno is not None:
                # Que el error del arranque nombre el archivo aunque el OSError original no lo traiga.
                raise type(exc)(exc.errno, exc.strerror, str(path)) from exc
            raise
        log.warning("%s: no pude leerlo (%s)", path.name, type(exc).__name__)
        return None
    try:
        dato = json.loads(texto)
    except ValueError as exc:
        apartar_roto(path, f"no parseable ({exc})")
        return None
    if forma is not None and not isinstance(dato, forma):
        apartar_roto(path, f"no es {forma.__name__} (es {type(dato).__name__})")
        return None
    return dato
