"""Dónde viven los sockets unix de Colmena. Una sola regla: bajo `XDG_RUNTIME_DIR`; sin esa variable no hay ruta.

Los permisos (0700 en la carpeta, 0600 en el socket) los pone `ganchos.canal.abrir_servidor_unix`.
`ganchos/colmena_gancho.py` es stdlib puro y conserva su copia de `socket_ganchos`; un test las ata.
"""
import os
from pathlib import Path
from typing import Mapping, Optional


def runtime_dir(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    base = (environ if environ is not None else os.environ).get("XDG_RUNTIME_DIR")
    return Path(base) if base and os.path.isabs(base) else None


def _socket(carpeta: str, nombre: str, environ: Optional[Mapping[str, str]]) -> Optional[Path]:
    base = runtime_dir(environ)
    return base / carpeta / nombre if base else None


def socket_ganchos(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena", "ganchos.sock", environ)


def socket_mcp(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena", "mcp.sock", environ)


def socket_recarga(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena", "recarga.sock", environ)


def socket_nudo(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena", "nudo.sock", environ)


def socket_navegador(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena", "navegador.sock", environ)


def socket_guardian(environ: Optional[Mapping[str, str]] = None) -> Optional[Path]:
    return _socket("colmena-guardian", "guardian.sock", environ)
