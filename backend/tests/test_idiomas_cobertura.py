"""Cada error que el servidor le devuelve a la pantalla tiene su inglés en el catálogo.

Mira los textos de `HTTPException(detail=...)`, `JSONResponse({"detail": ...})` y de las excepciones de
dominio (`raise AlgoError(status, "texto")`), con f-strings incluidos. Los archivos de PENDIENTES todavía
no están traducidos: la lista solo se achica.
"""
import ast
import pathlib
import re

from orquestador.idiomas.en import TEXTOS

RAIZ = pathlib.Path(__file__).resolve().parents[1] / "orquestador"

PENDIENTES: frozenset[str] = frozenset({
})

_PROPIAS = {"ValueError", "TypeError", "KeyError", "RuntimeError", "OSError", "AssertionError",
            "NotImplementedError", "AttributeError", "IndexError", "LookupError", "SystemExit",
            "PermissionError", "FileNotFoundError", "TimeoutError", "ConnectionError", "Exception"}


def canonico(t: str) -> str:
    return re.sub(r"\{[a-zA-Z_][a-zA-Z0-9_]*\}", "{}", t)


def _texto(nodo) -> str | None:
    if isinstance(nodo, ast.Constant) and isinstance(nodo.value, str):
        return nodo.value
    if isinstance(nodo, ast.JoinedStr):
        partes = []
        for v in nodo.values:
            if isinstance(v, ast.Constant):
                partes.append(str(v.value))
            else:
                partes.append("{}")
        return "".join(partes)
    return None


def _nombre(func) -> str:
    if isinstance(func, ast.Name):
        return func.id
    if isinstance(func, ast.Attribute):
        return func.attr
    return ""


def textos_de(codigo: str) -> list[tuple[int, str]]:
    hallados = []
    for n in ast.walk(ast.parse(codigo)):
        if not isinstance(n, ast.Call):
            continue
        nombre = _nombre(n.func)
        candidatos = []
        if nombre == "HTTPException":
            candidatos = [k.value for k in n.keywords if k.arg == "detail"] + list(n.args[1:2])
        elif nombre == "JSONResponse" and n.args and isinstance(n.args[0], ast.Dict):
            d = n.args[0]
            candidatos = [v for k, v in zip(d.keys, d.values) if isinstance(k, ast.Constant) and k.value == "detail"]
        elif nombre.endswith("Error") and nombre not in _PROPIAS:
            candidatos = [a for a in n.args if _texto(a) is not None][:1]
        for c in candidatos:
            t = _texto(c)
            es_codigo = t is not None and re.fullmatch(r"[a-z0-9_]+", t) is not None
            if t and not es_codigo and re.search(r"[a-záéíóúñ]{2}", t, re.I) and canonico(t).strip("{} :.") != "":
                hallados.append((n.lineno, t))
    return hallados


def faltantes() -> dict[str, list[tuple[int, str]]]:
    conocidos = {canonico(k) for k in TEXTOS}
    por_archivo: dict[str, list[tuple[int, str]]] = {}
    for p in sorted(RAIZ.rglob("*.py")):
        rel = str(p.relative_to(RAIZ))
        if rel.startswith("idiomas/"):
            continue
        faltan = [(ln, t) for ln, t in textos_de(p.read_text()) if t not in TEXTOS and t not in conocidos]
        if faltan:
            por_archivo[rel] = faltan
    return por_archivo


def test_detecta_los_tres_casos():
    codigo = (
        'raise HTTPException(status_code=403, detail="PIN incorrecto")\n'
        'return JSONResponse({"detail": f"Hay {n} cosas"}, status_code=400)\n'
        'raise TraspasoError(409, f"la terminal {x} ya no está")\n'
        'raise ValueError("interno")\n'
    )
    assert [t for _, t in textos_de(codigo)] == ["PIN incorrecto", "Hay {} cosas", "la terminal {} ya no está"]


def test_codigos_no_son_textos():
    assert textos_de('raise GuiaError(409, "sin_guia")\n') == []


def test_errores_traducidos():
    falta = {k: v for k, v in faltantes().items() if k not in PENDIENTES}
    resumen = {k: [f"{ln}: {t}" for ln, t in v[:5]] for k, v in falta.items()}
    assert not falta, f"textos sin inglés en idiomas/en (o el archivo a PENDIENTES): {resumen}"


def test_pendientes_solo_se_achica():
    falta = faltantes()
    listos = sorted(p for p in PENDIENTES if p not in falta)
    assert not listos, f"ya están traducidos, sacalos de PENDIENTES: {listos}"
