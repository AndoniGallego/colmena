"""Foto de las sesiones que trabajaban justo antes de reiniciar el guardián en una publicación.

`orquestador publicar --guardian` la guarda; al arrancar, Colmena la consume y programa un despertador por sesión
para que retomen el turno que el reinicio les cortó.
"""
import json
import logging
from datetime import datetime
from pathlib import Path

from .almacen import leer_json, private_write
from .despertadores import DespertadorError
from .guardian.protocolo import TITULO_TRABAJANDO

log = logging.getLogger(__name__)

ARCHIVO = "despertar-al-reiniciar.json"
MAX_EDAD_S = 900
TEXTO = (
    "Colmena se reinició por una publicación y tu turno quedó cortado. Seguí desde donde estabas. "
    "La publicación ya terminó; no vuelvas a correr `orquestador publicar`."
)


def sesiones_trabajando(tablero: dict, protegidos, es_interna, con_fondo=()) -> list[dict]:
    espacios = {e.get("id"): str(e.get("nombre") or "") for e in tablero.get("espacios") or [] if isinstance(e, dict)}
    con_fondo = set(con_fondo or ())
    vedados = {str(p).strip().casefold() for p in protegidos or [] if isinstance(p, str)}
    out = []
    for s in tablero.get("sesiones") or []:
        if not isinstance(s, dict) or s.get("programa") != "claude" or s.get("estado") in ("terminada", "perdida"):
            continue
        trabaja = TITULO_TRABAJANDO.match(str(s.get("titulo") or "")) or s.get("id") in con_fondo
        if not s.get("claude_session_id") or not trabaja:
            continue
        if espacios.get(s.get("espacio_id"), "").strip().casefold() in vedados:
            continue
        if any(c and es_interna(c) for c in (s.get("cwd"), s.get("cwd_primer_plano"))):
            continue
        out.append({"pane_id": s["id"], "nombre": str(s.get("nombre") or s["id"])})
    return out


def guardar(directorio, sesiones: list[dict], ahora: datetime) -> None:
    creada = int(ahora.timestamp())
    sesiones = [s if _es_creada(s.get("creada")) else {**s, "creada": creada} for s in sesiones]
    datos = {"v": 1, "creada": creada, "sesiones": sesiones}
    private_write(Path(directorio) / ARCHIVO, json.dumps(datos))


def _es_creada(valor) -> bool:
    return isinstance(valor, int) and not isinstance(valor, bool)


def ident_de(pane_id: str, creada: int) -> str:
    return f"reinicio-{pane_id.replace(':', '_')}-{creada}"


def _leer(directorio, ahora: datetime):
    datos = leer_json(Path(directorio) / ARCHIVO, dict, tragar_oserror=True)
    if not datos or not isinstance(datos.get("creada"), int) or isinstance(datos.get("creada"), bool):
        return None
    edad = ahora.timestamp() - datos["creada"]
    if edad < 0 or edad > MAX_EDAD_S or not isinstance(datos.get("sesiones"), list):
        return None
    return datos


def foto_reciente(directorio, ahora: datetime) -> bool:
    return _leer(directorio, ahora) is not None


def sesiones_pendientes(directorio, ahora: datetime) -> list[dict]:
    datos = _leer(directorio, ahora)
    if not datos:
        return []
    return [s if _es_creada(s.get("creada")) else {**s, "creada": datos["creada"]}
            for s in datos["sesiones"] if isinstance(s, dict) and isinstance(s.get("pane_id"), str)]


def unir(viejas: list[dict], nuevas: list[dict]) -> list[dict]:
    """Una sesión que ya estaba en la foto vieja conserva su entrada (y su `creada`): así el ident no cambia."""
    vistos: set[str] = set()
    out = []
    for s in [*viejas, *nuevas]:
        if s["pane_id"] not in vistos:
            vistos.add(s["pane_id"])
            out.append(s)
    return out


def borrar(directorio) -> None:
    (Path(directorio) / ARCHIVO).unlink(missing_ok=True)


def consumir(directorio, despertadores, ahora: datetime) -> int:
    if not (Path(directorio) / ARCHIVO).exists():
        return 0
    datos = _leer(directorio, ahora)
    if datos is None:
        borrar(directorio)
        return 0
    creados = 0
    for s in datos["sesiones"]:
        creada = s.get("creada") if _es_creada(s.get("creada")) else datos["creada"]
        try:
            despertadores.crear(
                destino={"pane_id": s.get("pane_id"), "nombre": s.get("nombre")},
                texto=TEXTO, disparo={"tipo": "en", "minutos": 1}, origen={"tipo": "ando"},
                ident=ident_de(str(s.get("pane_id")), creada),
                cancelar_si_actividad_desde=creada,
            )
            creados += 1
        except (DespertadorError, AttributeError):
            log.warning("foto de reinicio: no pude programar el despertador de %s", s)
    borrar(directorio)
    return creados
