"""Bloque ```plan: el resumen "3/5" que muestra el tablero. Port de frontend/src/lib/plan.ts (`toPlan`, `avance`)."""
import re
from typing import Optional

from .bloques import LIMITES, de_tipos, lenient_json

_L = LIMITES["plan"]
_ESTADOS = ("pendiente", "en_curso", "hecho", "falla", "omitido")
# Los mensajes más recientes de Claude que se miran: un plan se reenvía al cerrar cada paso.
_MENSAJES = 40


def _texto(valor, limite: int) -> str:
    t = valor.strip() if isinstance(valor, str) else ""
    return t if len(t) <= limite else t[:limite - 1].rstrip() + "…"


def _slug(s: str) -> str:
    return re.sub(r"^-+|-+$", "", re.sub(r"[^a-z0-9_-]+", "-", s.strip().lower()))[:40]


def _estado(valor) -> str:
    e = re.sub(r"[\s-]+", "_", valor.strip().lower()) if isinstance(valor, str) else ""
    return e if e in _ESTADOS else "pendiente"


def to_plan(value) -> Optional[dict]:
    if not isinstance(value, dict) or not isinstance(value.get("pasos"), list):
        return None
    pasos = []
    for raw in value["pasos"]:
        if not isinstance(raw, dict):
            continue
        texto = _texto(raw.get("texto"), _L["texto"])
        if not texto:
            continue
        pasos.append({"texto": texto, "estado": _estado(raw.get("estado"))})
        if len(pasos) == _L["pasos"]:
            break
    if not pasos:
        return None
    titulo = _texto(value.get("titulo"), _L["titulo"])
    ident = (_slug(value["id"]) if isinstance(value.get("id"), str) else "") or _slug(titulo) or "plan"
    return {"id": ident, "titulo": titulo, "pasos": pasos}


def plan_vigente(textos: list) -> Optional[dict]:
    """Resumen del último plan sin terminar entre los textos de Claude (el último por id gana), o None."""
    por_id: dict = {}
    for texto in textos[-_MENSAJES:]:
        if "plan" not in (texto or ""):
            continue
        for b in de_tipos(texto, ("plan",)):
            plan = to_plan(lenient_json(b.cuerpo)) if b.cerrado else None
            if plan:
                por_id.pop(plan["id"], None)
                por_id[plan["id"]] = plan
    for plan in reversed(list(por_id.values())):
        pasos = plan["pasos"]
        hechos = sum(1 for p in pasos if p["estado"] in ("hecho", "omitido"))
        if hechos == len(pasos):
            continue
        actual = next((p for p in pasos if p["estado"] == "en_curso"), None) or next((p for p in pasos if p["estado"] == "pendiente"), None)
        return {"id": plan["id"], "titulo": plan["titulo"], "hechos": hechos, "total": len(pasos),
                "actual": actual["texto"] if actual else "", "falla": any(p["estado"] == "falla" for p in pasos)}
    return None
