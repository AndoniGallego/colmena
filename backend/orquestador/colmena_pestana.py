"""Detecta pedidos de pestaña vía echo [colmena-pestana] {json} en Bash."""
import json
import logging
import re

from .claude_cli import modelo_valido

log = logging.getLogger(__name__)

MARCA = "[colmena-pestana]"
# 3900 + PREFIJO_PEDIDO entra en mensaje.MAX_TEXT (4000).
MAX_MENSAJE = 3900
MAX_NOMBRE = 60

_CONTROL = re.compile(r"[\x00-\x1f\x7f]+")
_ECHO = re.compile(
    r"""^\s*echo\s+(?:"([^"]*"""
    + re.escape(MARCA)
    + r"""[^"]*)"|'([^']*"""
    + re.escape(MARCA)
    + r"""[^']*)')\s*$""",
    re.I,
)


def _norm_mensaje(texto: str) -> str | None:
    t = _CONTROL.sub(" ", (texto or "").replace("\n", " "))
    t = " ".join(t.split())
    if not (1 <= len(t) <= MAX_MENSAJE):
        return None
    return t


def _norm_nombre(raw) -> str | None:
    if raw is None:
        return None
    if not isinstance(raw, str):
        return None
    t = _CONTROL.sub(" ", raw.strip())
    t = " ".join(t.split())
    if not t or len(t) > MAX_NOMBRE:
        return None
    return t


_TIPOS_PESTANA = frozenset({"claude", "terminal"})
MAX_PESTANAS = 6
MAX_COMANDO = 500


def _norm_pestanas(data: dict, carpeta_def: str) -> list[dict] | None:
    raw = data.get("pestanas")
    if raw is None:
        return None
    if not isinstance(raw, list) or not (1 <= len(raw) <= MAX_PESTANAS):
        return None
    out: list[dict] = []
    for p in raw:
        if not isinstance(p, dict):
            return None
        nombre = _norm_nombre(p.get("nombre"))
        if not nombre:
            return None
        tipo = p.get("tipo")
        if tipo not in _TIPOS_PESTANA:
            return None
        carp = p.get("carpeta")
        if carp is None or (isinstance(carp, str) and not carp.strip()):
            carpeta = carpeta_def
        elif isinstance(carp, str):
            carpeta = carp.strip()
        else:
            return None
        fila: dict = {"nombre": nombre, "tipo": tipo, "carpeta": carpeta}
        if tipo == "claude":
            mensaje = _norm_mensaje(p.get("mensaje") or "")
            if not mensaje:
                return None
            fila["mensaje"] = mensaje
        else:
            cmd = p.get("comando")
            if cmd is not None:
                if not isinstance(cmd, str):
                    return None
                t = _CONTROL.sub(" ", cmd).strip(" ")
                if t:
                    # Lo que muestra la tarjeta es lo que queda escrito: sin invisibles, bidi ni NBSP.
                    from .terminales_acciones import validar_comando
                    from .dominio import TraspasoError

                    try:
                        t = validar_comando(t)
                    except TraspasoError:
                        return None
                    t = " ".join(parte for parte in t.split(" ") if parte)
                if len(t) > MAX_COMANDO:
                    return None
                if t:
                    fila["comando"] = t
        out.append(fila)
    return out


MAX_TERMINAL = 64
DESTINOS_CERRAR = ("terminal", "sesion", "pestana", "tarjeta")
MAX_PEDIDO_CURSOR = 4000
IAS_OBRERA = ("cursor", "codex", "gemini", "claude")


def _pedido_cursor(data: dict) -> dict | None:
    """{"accion":"cursor","carpeta","nombre","pedido",["modelo"],["ia"]}: una abeja de fondo (Cursor, Codex, Gemini
    o Claude; `ia` fuera de esa lista no forma pedido) que Ando aprueba."""
    carpeta = data.get("carpeta")
    if not isinstance(carpeta, str) or not carpeta.strip():
        return None
    nombre = _norm_nombre(data.get("nombre"))
    raw = data.get("pedido")
    if not nombre or not isinstance(raw, str):
        return None
    pedido = " ".join(_CONTROL.sub(" ", raw).split())
    if not (1 <= len(pedido) <= MAX_PEDIDO_CURSOR):
        return None
    out = {"accion": "cursor", "carpeta": carpeta.strip(), "nombre": nombre, "pedido": pedido}
    if "modelo" in data:
        modelo = data["modelo"]
        if not modelo_valido(modelo):
            return None
        out["modelo"] = modelo
    if "ia" in data:
        if data["ia"] not in IAS_OBRERA:
            return None
        out["ia"] = data["ia"]
    return out


MAX_TAREA_LIBRE = 3500
BASES_TAREA = ("defecto", "mi_rama")


def _relacion(data: dict) -> tuple[bool, str | None]:
    """(válida, "hermana" o None): ausente, null o "hija" es hija; cualquier otro valor no vale."""
    valor = data.get("relacion")
    if valor in (None, "hija"):
        return True, None
    return (True, "hermana") if valor == "hermana" else (False, None)


def _pedido_tarea(data: dict) -> dict | None:
    """{"accion":"tarea","carpeta","mensaje",["nombre"],["base"]}: tarea sin ticket en una copia aparte del repo.
    El tope es menor que el de un mensaje: al armar el texto de la sesión se le suma el encabezado."""
    carpeta = data.get("carpeta")
    if not isinstance(carpeta, str) or not carpeta.strip():
        return None
    mensaje = _norm_mensaje(data.get("mensaje") or "") if isinstance(data.get("mensaje") or "", str) else None
    if not mensaje or len(mensaje) > MAX_TAREA_LIBRE:
        return None
    base = data.get("base", "defecto")
    if base not in BASES_TAREA:
        return None
    valida, relacion = _relacion(data)
    if not valida:
        return None
    out = {"accion": "tarea", "carpeta": carpeta.strip(), "mensaje": mensaje, "base": base}
    if relacion:
        out["relacion"] = relacion
    if data.get("nombre") is not None:
        nombre = _norm_nombre(data.get("nombre"))
        if not nombre:
            return None
        out["nombre"] = nombre
    return out


def _pedido_accion(data: dict) -> dict | None:
    """Cerrar una terminal, sesión, pestaña o tarjeta ({"accion":"cerrar","<destino>":"<id o nombre>"}) o pedir un trabajador Cursor."""
    if data.get("accion") == "cursor":
        return _pedido_cursor(data)
    if data.get("accion") == "tarea":
        return _pedido_tarea(data)
    if data.get("accion") != "cerrar":
        return None
    presentes = [k for k in DESTINOS_CERRAR if k in data]
    if len(presentes) != 1:
        return None
    clave = presentes[0]
    sel = data[clave]
    if not isinstance(sel, str) or _CONTROL.search(sel):
        return None
    sel = sel.strip()
    if not (1 <= len(sel) <= MAX_TERMINAL):
        return None
    if clave == "terminal":
        return {"accion": "cerrar", "terminal": sel}
    return {"accion": "cerrar", "objetivo": clave, "sel": sel}


def pedido_desde_comando_bash(command: str) -> dict | None:
    if not isinstance(command, str) or MARCA not in command:
        return None
    m = _ECHO.match(command.strip())
    if not m:
        return None
    raw = m.group(1) or m.group(2) or ""
    idx = raw.lower().find(MARCA.lower())
    if idx < 0:
        return None
    resto = raw[idx + len(MARCA) :].lstrip(" :—-")
    if not resto:
        log.info("colmena-pestana sin JSON")
        return None
    try:
        data = json.loads(resto)
    except (ValueError, TypeError):
        log.info("colmena-pestana JSON inválido")
        return None
    return pedido_desde_dict(data)


def pedido_desde_dict(data) -> dict | None:
    """Valida y normaliza un pedido ya parseado (marca o MCP): mismo resultado para la misma entrada."""
    if not isinstance(data, dict):
        return None
    if "accion" in data:
        return _pedido_accion(data)
    carpeta = data.get("carpeta")
    if not isinstance(carpeta, str) or not carpeta.strip():
        log.info("colmena-pestana sin carpeta")
        return None
    carpeta = carpeta.strip()
    pestanas = _norm_pestanas(data, carpeta)
    tarjeta = _norm_nombre(data.get("tarjeta"))
    valida, relacion = _relacion(data)
    if not valida:
        log.info("colmena-pestana relacion inválida")
        return None
    if pestanas is not None:
        out = {"carpeta": carpeta, "mensaje": "", "pestanas": pestanas}
        if relacion:
            out["relacion"] = relacion
        if nombre := _norm_nombre(data.get("nombre")):
            out["nombre"] = nombre
        if tarjeta:
            out["tarjeta"] = tarjeta
        return out
    mensaje = _norm_mensaje(data.get("mensaje") or "")
    if not mensaje:
        log.info("colmena-pestana mensaje inválido")
        return None
    nombre = _norm_nombre(data.get("nombre"))
    out = {"carpeta": carpeta, "mensaje": mensaje}
    if nombre:
        out["nombre"] = nombre
    if relacion:
        out["relacion"] = relacion
    if tarjeta:
        return None
    return out
