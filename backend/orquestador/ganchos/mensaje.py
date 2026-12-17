import hashlib
import json
import re
from dataclasses import dataclass

from ..digest import SESSION_ID
from ..enchufe.ids import GUARDIAN_RE, ID_RE, PANE_RE, valido
from ..redaccion import redactar
from .colmena_gancho import EVENTOS, MODOS_VALIDOS, TOPE_HERRAMIENTA, recortar_json, recortar_texto

_MAX_ID = 128
_TOOL_USE_ID = re.compile(r"^[A-Za-z0-9_-]+$")
_ORIGENES = frozenset({"global", "settings"})
_CAMPOS_IDS = ("colmena", "herdr_pane", "herdr_tab", "herdr_workspace", "claude")
_VALIDADORES = {
    "colmena": GUARDIAN_RE,
    "herdr_pane": PANE_RE,
    "herdr_tab": ID_RE,
    "herdr_workspace": ID_RE,
    "claude": SESSION_ID,
}


def modo_permiso(valor: object) -> str | None:
    if valor == "manual":
        return "default"
    return valor if isinstance(valor, str) and valor in MODOS_VALIDOS else None


@dataclass(frozen=True)
class Ids:
    colmena: str | None
    herdr_pane: str | None
    herdr_tab: str | None
    herdr_workspace: str | None
    claude: str | None


@dataclass(frozen=True)
class MensajeGancho:
    evento: str
    origen: str
    ids: Ids
    datos: dict

    @property
    def tool_use_id(self) -> str | None:
        valor = self.datos.get("tool_use_id")
        return valor if isinstance(valor, str) else None

    @property
    def agent_id(self) -> str | None:
        """Id del subagente que disparó el evento; None si viene del hilo principal."""
        valor = self.datos.get("agent_id")
        return valor if isinstance(valor, str) and valor and len(valor) <= _MAX_ID else None

    @property
    def herramienta(self) -> str | None:
        valor = self.datos.get("tool_name")
        return valor if isinstance(valor, str) else None


def _id_valido(campo: str, valor: object) -> bool:
    if valor is None:
        return True
    if not isinstance(valor, str) or len(valor) > _MAX_ID:
        return False
    return valido(_VALIDADORES[campo], valor)


def _tool_use_id_valido(valor: object) -> bool:
    if valor is None:
        return True
    if not isinstance(valor, str) or len(valor) > _MAX_ID:
        return False
    return _TOOL_USE_ID.fullmatch(valor) is not None


def parsear(linea: bytes) -> MensajeGancho | None:
    try:
        texto = linea.decode("utf-8").rstrip("\n")
        raw = json.loads(texto)
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError, RecursionError):
        return None
    if not isinstance(raw, dict):
        return None
    v = raw.get("v")
    if type(v) is not int or v != 1:
        return None
    evento = raw.get("evento")
    if not isinstance(evento, str) or evento not in EVENTOS:
        return None
    origen = raw.get("origen")
    if not isinstance(origen, str) or origen not in _ORIGENES:
        return None
    datos = raw.get("datos")
    if not isinstance(datos, dict):
        return None
    ids_raw = raw.get("ids")
    if not isinstance(ids_raw, dict):
        return None
    for campo in _CAMPOS_IDS:
        if campo not in ids_raw or not _id_valido(campo, ids_raw.get(campo)):
            return None
    if not _tool_use_id_valido(datos.get("tool_use_id")):
        return None
    if datos.get("agent_id") is not None and not _tool_use_id_valido(datos["agent_id"]):
        return None
    ids = Ids(
        colmena=ids_raw.get("colmena"),
        herdr_pane=ids_raw.get("herdr_pane"),
        herdr_tab=ids_raw.get("herdr_tab"),
        herdr_workspace=ids_raw.get("herdr_workspace"),
        claude=ids_raw.get("claude"),
    )
    return MensajeGancho(evento=evento, origen=origen, ids=ids, datos=datos)


def redactar_entrada(valor: object) -> object:
    if isinstance(valor, str):
        return redactar(valor)
    if isinstance(valor, dict):
        return {k: redactar_entrada(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [redactar_entrada(v) for v in valor]
    return valor


def huella_herramienta(agente: str | None, herramienta: str | None, tool_input: object) -> str | None:
    """Huella de una llamada a herramienta comparable entre PermissionRequest, PreToolUse y PostToolUse.

    El gancho recorta tool_input a TOPE_HERRAMIENTA en Pre/Post y a más en PermissionRequest:
    se compara el mismo prefijo serializado para que las dos formas den igual.
    """
    if isinstance(tool_input, dict):
        recortado, _ = recortar_json(tool_input, TOPE_HERRAMIENTA)
        texto = recortado if isinstance(recortado, str) else json.dumps(recortado, ensure_ascii=False)
    elif isinstance(tool_input, str):
        texto, _ = recortar_texto(tool_input, TOPE_HERRAMIENTA)
    else:
        return None
    crudo = "\0".join((agente or "", herramienta or "", texto))
    return hashlib.sha256(crudo.encode("utf-8", "replace")).hexdigest()
