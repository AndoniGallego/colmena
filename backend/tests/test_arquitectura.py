"""Normas de arquitectura del backend, chequeadas con AST.

Cada norma tiene una allowlist EXPLICITA con lo que hoy no la cumple. Las allowlists solo
se achican: si arreglas un caso, sacalo de la lista (el test avisa cuando una entrada ya no
hace falta). Agregar una entrada nueva requiere justificarla en el commit.
"""
import ast
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parents[1] / "orquestador"
PAQUETE = "orquestador"

# Ciclos de import permitidos: ninguno. El grafo incluye los imports perezosos (dentro de funciones), asi que
# esconder un ciclo con un import tardio no lo evita; si hace falta uno, hay que justificarlo aca.
CICLOS_PERMITIDOS: list = []

# Unicos modulos que pueden importar app.py (la raiz de composicion): el CLI y la entrada que arranca uvicorn.
IMPORTAN_APP_PERMITIDOS = {"cli", "entrada"}

# Modulos que hoy usan os.environ / os.getenv / os.putenv (cuenta de referencias), con el maximo de lecturas permitido en cada uno.
# Los sockets unix se resuelven en rutas.py; el resto del entorno sigue repartido.
ENTORNO_PERMITIDO = {
    "ciclo_vida": 1,
    "claude_cli": 1,
    "cli": 1,
    "composicion": 3,
    "config": 3,
    "copiloto": 1,
    "enchufe.snapshot": 1,
    "entornos": 1,
    "entornos_vigia": 1,
    "evals_corrida": 1,
    "exportar": 2,
    "ganchos.colmena_gancho": 1,
    "git_seguro": 1,
    "guardian.__main__": 3,
    "guardian.lanzador": 3,
    "instalador": 3,
    "ir_a_pc": 1,
    "kit_trabajo": 2,
    "kit_vista": 1,
    "limpieza": 1,
    "montaje": 1,
    "motores": 1,
    "mrs": 2,
    "navegador_pc_cli": 1,
    "nueva_tarea": 1,
    "piezas.horas": 1,
    "preparar_copia": 1,
    "push": 1,
    "rutas": 1,
    "statusline": 1,
    "voz": 2,
}


def _modulos():
    mods = {}
    for p in RAIZ.rglob("*.py"):
        partes = list(p.relative_to(RAIZ).with_suffix("").parts)
        if partes[-1] == "__init__":
            partes = partes[:-1]
        mods[".".join(partes)] = p
    return mods


def _arbol(p):
    return ast.parse(p.read_text(encoding="utf-8"))


def _importados(nombre, ruta, mods):
    """Modulos del paquete que importa `nombre` (incluye imports perezosos)."""
    pkg = nombre if ruta.name == "__init__.py" else nombre.rpartition(".")[0]
    out = set()
    for n in ast.walk(_arbol(ruta)):
        if isinstance(n, ast.Import):
            for a in n.names:
                if a.name.startswith(PAQUETE + "."):
                    cand = a.name[len(PAQUETE) + 1:]
                    if cand in mods:
                        out.add(cand)
        elif isinstance(n, ast.ImportFrom):
            if n.level:
                base = pkg.split(".") if pkg else []
                base = base[: len(base) - (n.level - 1)]
                b = ".".join(base + ([n.module] if n.module else []))
            elif n.module == PAQUETE or (n.module or "").startswith(PAQUETE + "."):
                b = n.module[len(PAQUETE) + 1:]
            else:
                continue
            if b in mods:
                out.add(b)
            for a in n.names:
                sub = f"{b}.{a.name}" if b else a.name
                if sub in mods:
                    out.add(sub)
    out.discard(nombre)
    return out


def _grafo():
    mods = _modulos()
    return {m: _importados(m, p, mods) for m, p in mods.items()}


def _componentes_fuertes(g):
    idx, low, pila, en_pila, salida, n = {}, {}, [], set(), [], [0]

    def visitar(v):
        idx[v] = low[v] = n[0]
        n[0] += 1
        pila.append(v)
        en_pila.add(v)
        for w in g[v]:
            if w not in idx:
                visitar(w)
                low[v] = min(low[v], low[w])
            elif w in en_pila:
                low[v] = min(low[v], idx[w])
        if low[v] == idx[v]:
            comp = set()
            while True:
                w = pila.pop()
                en_pila.discard(w)
                comp.add(w)
                if w == v:
                    break
            if len(comp) > 1:
                salida.append(comp)

    for v in g:
        if v not in idx:
            visitar(v)
    return salida


def test_sin_ciclos_de_import_nuevos():
    nuevos = [
        sorted(c) for c in _componentes_fuertes(_grafo())
        if not any(c <= permitido for permitido in CICLOS_PERMITIDOS)
    ]
    assert not nuevos, f"ciclos de import nuevos (incluye imports perezosos): {nuevos}"


def test_ciclos_permitidos_siguen_vigentes():
    vivos = _componentes_fuertes(_grafo())
    obsoletos = [sorted(p) for p in CICLOS_PERMITIDOS if not any(c & p for c in vivos)]
    assert not obsoletos, f"ciclos ya rotos: sacalos de CICLOS_PERMITIDOS: {obsoletos}"


def test_nadie_importa_app_salvo_cli_y_entrada():
    g = _grafo()
    quienes = {m for m, deps in g.items() if "app" in deps}
    assert quienes <= IMPORTAN_APP_PERMITIDOS, (
        f"importan app.py fuera de la allowlist: {sorted(quienes - IMPORTAN_APP_PERMITIDOS)}"
    )


def _lecturas_entorno(ruta):
    n = 0
    for nodo in ast.walk(_arbol(ruta)):
        if isinstance(nodo, ast.Attribute) and isinstance(nodo.value, ast.Name) and nodo.value.id == "os":
            if nodo.attr in ("environ", "getenv", "putenv"):
                n += 1
        elif isinstance(nodo, ast.ImportFrom) and nodo.module == "os":
            n += sum(1 for a in nodo.names if a.name in ("environ", "getenv", "putenv"))
    return n


def test_os_environ_solo_en_la_allowlist():
    mods = _modulos()
    hoy = {m: _lecturas_entorno(p) for m, p in mods.items()}
    hoy = {m: c for m, c in hoy.items() if c}
    nuevos = {m: c for m, c in hoy.items() if m not in ENTORNO_PERMITIDO}
    crecidos = {m: (c, ENTORNO_PERMITIDO[m]) for m, c in hoy.items()
                if m in ENTORNO_PERMITIDO and c > ENTORNO_PERMITIDO[m]}
    assert not nuevos, f"modulos nuevos que leen el entorno: {nuevos}"
    assert not crecidos, f"mas lecturas de entorno que lo permitido (hoy, tope): {crecidos}"
    sobran = sorted(m for m, tope in ENTORNO_PERMITIDO.items() if hoy.get(m, 0) < tope)
    assert not sobran, f"bajaron las lecturas: achica ENTORNO_PERMITIDO para {sobran}"


def test_el_grafo_ve_los_imports_perezosos(tmp_path):
    a, b = tmp_path / "a.py", tmp_path / "b.py"
    a.write_text("def f():\n    from .b import x\n    import orquestador.b\n", encoding="utf-8")
    b.write_text("from . import a\n", encoding="utf-8")
    mods = {"a": a, "b": b}
    g = {m: _importados(m, p, mods) for m, p in mods.items()}
    assert g == {"a": {"b"}, "b": {"a"}}
    assert _componentes_fuertes(g) == [{"a", "b"}]


# getLogger con un nombre literal: solo la raiz del paquete, donde el servidor engancha la telemetria.
LOGGERS_LITERALES_PERMITIDOS = {("cli", "orquestador")}


def _loggers_literales():
    out = set()
    for nombre, ruta in _modulos().items():
        for n in ast.walk(_arbol(ruta)):
            if (isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "getLogger"
                    and n.args and isinstance(n.args[0], ast.Constant) and isinstance(n.args[0].value, str)):
                out.add((nombre, n.args[0].value))
    return out


def test_los_loggers_usan_name():
    nuevos = _loggers_literales() - LOGGERS_LITERALES_PERMITIDOS
    assert not nuevos, f"usa logging.getLogger(__name__): {sorted(nuevos)}"
    assert LOGGERS_LITERALES_PERMITIDOS <= _loggers_literales(), "entrada de LOGGERS_LITERALES_PERMITIDOS que ya no hace falta"
