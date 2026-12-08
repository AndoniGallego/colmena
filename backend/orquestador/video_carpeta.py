"""Dónde queda lo preparado de un video y cómo leer su estado; sin dependencias, así uploads lo usa sin ciclos."""
import json
from pathlib import Path
from typing import Optional

ESTADO = "estado.json"
TRANSCRIPCION = "transcripcion.txt"


def carpeta_de(path: Path) -> Path:
    return path.with_name(path.name + ".video")


def nombre_cuadro(segundo: int) -> str:
    return f"cuadro-{segundo:04d}s.jpg"


def leer_estado(path: Path) -> Optional[dict]:
    try:
        datos = json.loads((carpeta_de(path) / ESTADO).read_text())
    except (OSError, ValueError):
        return None
    return datos if isinstance(datos, dict) else None
