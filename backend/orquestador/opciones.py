"""Port de `toOpciones` y `signature` de frontend/src/lib: los casos de opciones.casos.json valen para los dos."""
import re
from typing import Optional

from .bloques import LIMITES, de_tipos, lenient_json

_L = LIMITES["opciones"]
MAX_OPCIONES = _L["max_opciones"]
MAX_LABEL = _L["label"]
MAX_DETALLE = _L["detalle"]
MAX_PREGUNTA = _L["pregunta"]

# El mismo conjunto que String.prototype.trim de JS (Python strip() también come \x1c-\x1f).
_JS_WS = " \t\n\v\f\r             " \
         "    　﻿"


def _units(text: str) -> list:
    raw = text.encode("utf-16-le", "surrogatepass")
    return [int.from_bytes(raw[i:i + 2], "little") for i in range(0, len(raw), 2)]


def _from_units(units: list) -> str:
    return b"".join(u.to_bytes(2, "little") for u in units).decode("utf-16-le", "surrogatepass")


def _clip(value, limit: int) -> str:
    text = value.strip(_JS_WS) if isinstance(value, str) else ""
    units = _units(text)
    if len(units) <= limit:
        return text
    return _from_units(units[:limit - 1]).rstrip(_JS_WS) + "…"


def to_opciones(value) -> Optional[dict]:
    if not isinstance(value, dict) or not isinstance(value.get("opciones"), list):
        return None
    opciones = []
    for raw in value["opciones"]:
        if not isinstance(raw, dict):
            continue
        label = _clip(raw.get("label"), MAX_LABEL)
        if not label:
            continue
        opciones.append({"label": label, "detalle": _clip(raw.get("detalle"), MAX_DETALLE),
                         "recomendada": raw.get("recomendada") is True})
        if len(opciones) == MAX_OPCIONES:
            break
    return {"pregunta": _clip(value.get("pregunta"), MAX_PREGUNTA), "opciones": opciones} if opciones else None


_F = LIMITES["formulario"]
MAX_ID = 30


def _una_linea(value) -> str:
    return re.sub(f"[{_JS_WS}]+", " ", value).strip(_JS_WS) if isinstance(value, str) else ""


def _opciones_de_campo(raw) -> list:
    out = []
    for r in raw if isinstance(raw, list) else []:
        if not isinstance(r, dict):
            continue
        label = _clip(_una_linea(r.get("label")), MAX_LABEL)
        if not label:
            continue
        out.append({"label": label, "detalle": _clip(r.get("detalle"), MAX_DETALLE), "recomendada": r.get("recomendada") is True})
        if len(out) == _F["opciones"]:
            break
    return out


def to_formulario(value) -> Optional[dict]:
    """Port de `toFormulario` (frontend/src/lib/formulario.ts); los casos de opciones.casos.json valen para los dos."""
    if not isinstance(value, dict) or not isinstance(value.get("campos"), list):
        return None
    campos = []
    vistos = set()
    for pos, raw in enumerate(value["campos"]):
        if not isinstance(raw, dict):
            continue
        pregunta = _clip(raw.get("pregunta"), _F["pregunta"])
        opciones = _opciones_de_campo(raw.get("opciones"))
        texto = not opciones and raw.get("texto") is True
        if not pregunta or (not opciones and not texto):
            continue
        ident = re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9_-]+", "-", (raw.get("id") if isinstance(raw.get("id"), str) else "").strip(_JS_WS).lower()))[:MAX_ID] or f"c{pos + 1}"
        if ident in vistos:
            continue
        vistos.add(ident)
        campos.append({"id": ident, "pregunta": pregunta, "opciones": opciones, "texto": texto,
                       "opcional": raw.get("opcional") is True})
        if len(campos) == _F["campos"]:
            break
    return {"titulo": _clip(_una_linea(value.get("titulo")), _F["titulo"]), "campos": campos} if campos else None


def contar_formularios(text: str) -> int:
    """Cuántos bloques ```formulario válidos trae el mensaje."""
    return sum(1 for b in de_tipos(text or "", ("formulario",)) if to_formulario(lenient_json(b.cuerpo)))


def analizar(text: str) -> tuple:
    """(tarjetas ```opciones válidas en orden, si el mensaje termina con una de ellas o con un formulario);
    las inválidas no cuentan."""
    text = text or ""
    out = []
    termina = False
    pos = 0
    for b in de_tipos(text, ("diagrama", "opciones", "formulario"), legado=True):
        if b.tipo == "formulario":
            value = to_formulario(lenient_json(b.cuerpo))
        else:
            value = to_opciones(lenient_json(b.cuerpo)) if b.tipo == "opciones" else None
            if value:
                out.append(value)
        termina = value is not None
        pos = b.fin
    return out, termina and not text[pos:].strip()


def bloques_de(text: str) -> list:
    """Los bloques ```opciones y ```formulario válidos del mensaje, en el orden en que aparecen."""
    out = []
    for b in de_tipos(text or "", ("diagrama", "opciones", "formulario"), legado=True):
        if b.tipo == "opciones":
            v = to_opciones(lenient_json(b.cuerpo))
            if v:
                out.append({"tipo": "opciones", **v})
        elif b.tipo == "formulario":
            v = to_formulario(lenient_json(b.cuerpo))
            if v:
                out.append({"tipo": "formulario", **v})
    return out


def preguntas_de(text: str) -> list:
    return analizar(text)[0]


def _hash(text: str) -> str:
    h = 5381
    for unit in _units(text):
        h = ((h << 5) + h + unit) & 0xFFFFFFFF
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if not h:
            return out


def signature(ident: str, preguntas: list, formularios: list = ()) -> str:
    partes = [f"{q['pregunta']}\u0001" + "\u0002".join(o["label"] for o in q["opciones"]) for q in preguntas]
    partes += ["\u0004".join([f["titulo"], *(f"{c['id']}\u0001{c['pregunta']}\u0001"
                                             + "\u0002".join(o["label"] for o in c["opciones"]) + f"\u0001{c['texto']}"
                                             for c in f["campos"])]) for f in formularios]
    return f"{ident}:{_hash(chr(3).join(partes))}"
