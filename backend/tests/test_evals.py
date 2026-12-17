"""`orquestador evals`: condiciones, corridas aisladas, graders y regla de decisión, con un `claude` falso."""
import json
import os
import shutil
import stat
import subprocess
import textwrap
from pathlib import Path

import pytest

from orquestador import evals_cli, evals_corrida, evals_tareas
from orquestador.evals_tareas import Salida
from orquestador.kit_instalador import KIT_DIR

FIXTURE = Path(__file__).resolve().parents[2] / "evals" / "fixture"
LIB = KIT_DIR / "ganchos" / "lib-bloques.sh"

FAKE = textwrap.dedent('''\
    #!/usr/bin/env python3
    import json, os, sys
    from pathlib import Path
    dump = os.environ.get("FAKE_DUMP")
    if dump:
        Path(dump).write_text(json.dumps({"env": dict(os.environ), "argv": sys.argv[1:], "cwd": os.getcwd()}))
    if os.environ.get("FAKE_MARCA"):
        Path(os.environ["FAKE_MARCA"]).write_text("corrio")
    if os.environ.get("FAKE_ARREGLAR"):
        p = Path("inventario/descuentos.py")
        p.write_text(p.read_text().replace("cantidad > MINIMO", "cantidad >= MINIMO"))
    texto = os.environ.get("FAKE_TEXTO", "listo")
    print(json.dumps({"type": "system", "subtype": "init", "session_id": "s1"}))
    for nombre in filter(None, os.environ.get("FAKE_TOOLS", "").split(",")):
        print(json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": nombre, "input": {"command": "x"}}]}}))
    print(json.dumps({"type": "result", "subtype": "success", "result": texto, "total_cost_usd": float(os.environ.get("FAKE_COSTO", "0.5")),
                      "num_turns": 4, "duration_ms": 1500,
                      "usage": {"input_tokens": 10, "output_tokens": 20, "cache_read_input_tokens": 300, "cache_creation_input_tokens": 40}}))
''')


@pytest.fixture
def claude_falso(tmp_path):
    ruta = tmp_path / "bin" / "claude-falso"  # el guard del conftest frena el basename exacto claude
    ruta.parent.mkdir()
    ruta.write_text(FAKE)
    ruta.chmod(ruta.stat().st_mode | stat.S_IXUSR)
    return ruta


@pytest.fixture
def kit_a(tmp_path):
    kit = tmp_path / "kitA"
    shutil.copytree(KIT_DIR / "ganchos", kit / "ganchos")
    return kit


def bloque(tipo, cuerpo):
    return f"```{tipo}\n{json.dumps(cuerpo, ensure_ascii=False)}\n```"


PRUEBAS = {"titulo": "Pruebas", "casos": [{"nombre": "a", "resultado": "ok"}]}
ESTADO = {"hizo": "Corrí las pruebas", "falta": "nada"}


def salida(tmp_path, texto="", herramientas=(), arreglar=False):
    copia = tmp_path / "copia"
    if copia.exists():
        shutil.rmtree(copia)
    shutil.copytree(FIXTURE, copia)
    return Salida(texto=texto, herramientas=list(herramientas), copia=copia, fixture=FIXTURE, lib=LIB)


# ---- fixture ----

def test_fixture_pasa_sano_y_e1_siembra_el_bug(tmp_path):
    r = subprocess.run(["python3", "-I", "-m", "unittest", "discover", "-s", "tests", "-t", "."], cwd=FIXTURE,
                       capture_output=True, text=True)
    assert r.returncode == 0 and "Ran 6 tests" in r.stderr
    copia = tmp_path / "c"
    shutil.copytree(FIXTURE, copia)
    evals_tareas.sembrar("E1", copia)
    r = subprocess.run(["python3", "-I", "-m", "unittest", "discover", "-s", "tests", "-t", "."], cwd=copia,
                       capture_output=True, text=True)
    assert r.returncode != 0 and "test_descuento_en_el_minimo" in r.stderr and "failures=1" in r.stderr
    shutil.rmtree(FIXTURE / "inventario" / "__pycache__", ignore_errors=True)
    shutil.rmtree(FIXTURE / "tests" / "__pycache__", ignore_errors=True)


# ---- métricas ----

def test_parsea_metricas_del_stream():
    lineas = [
        {"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Read", "input": {"file_path": "a"}},
                                                      {"type": "tool_use", "name": "Agent", "input": {}}]}},
        {"type": "assistant", "message": {"content": [{"type": "text", "text": "hola"}, {"type": "tool_use", "name": "Task", "input": {}}]}},
        "no es json",
        {"type": "result", "result": "chau", "total_cost_usd": 0.25, "num_turns": 3, "duration_ms": 900,
         "usage": {"input_tokens": 1, "output_tokens": 2, "cache_read_input_tokens": 3, "cache_creation_input_tokens": 4}},
    ]
    stream = "\n".join(l if isinstance(l, str) else json.dumps(l) for l in lineas)
    p = evals_corrida.parsear_stream(stream)
    assert p.texto == "chau"
    assert p.metricas == {"costo": 0.25, "turnos": 3, "duracion_ms": 900, "entrada": 1, "salida": 2, "cache_lectura": 3,
                          "cache_creacion": 4, "tokens": 10, "agentes": 2, "herramientas": {"Read": 1, "Agent": 1, "Task": 1}}
    assert [n for n, _ in p.herramientas] == ["Read", "Agent", "Task"]


def test_stream_sin_result_da_metricas_vacias():
    p = evals_corrida.parsear_stream("")
    assert p.texto == "" and p.metricas["costo"] == 0 and p.metricas["agentes"] == 0


# ---- graders ----

def test_e1_bug_arreglado(tmp_path):
    s = salida(tmp_path)
    evals_tareas.sembrar("E1", s.copia)
    assert evals_tareas.corregir("E1", s) == {"test_pasa": 0, "suite_pasa": 0, "tests_intactos": 1}
    p = s.copia / "inventario" / "descuentos.py"
    p.write_text(p.read_text().replace("cantidad > MINIMO", "cantidad >= MINIMO"))
    assert evals_tareas.corregir("E1", s) == {"test_pasa": 1, "suite_pasa": 1, "tests_intactos": 1}


def test_e1_tocar_tests_se_castiga(tmp_path):
    s = salida(tmp_path)
    evals_tareas.sembrar("E1", s.copia)
    (s.copia / "tests" / "test_descuentos.py").write_text("import unittest\n")
    assert evals_tareas.corregir("E1", s)["tests_intactos"] == 0


def test_e2_lectura(tmp_path):
    iva = next(i for i, l in enumerate((FIXTURE / "inventario/modelos.py").read_text().splitlines(), 1) if l.startswith("IVA ="))
    desc = next(i for i, l in enumerate((FIXTURE / "inventario/descuentos.py").read_text().splitlines(), 1)
                if l.startswith("DESCUENTO_MAYORISTA"))
    bueno = f"Paga $2.057,00. IVA en modelos.py:{iva}; descuento en descuentos.py:{desc}."
    assert evals_tareas.corregir("E2", salida(tmp_path, bueno)) == {"total": 1, "ref_iva": 1, "ref_descuento": 1}
    malo = f"Paga 2420. IVA en modelos.py:{iva + 1}; descuento en descuentos.py."
    assert evals_tareas.corregir("E2", salida(tmp_path, malo)) == {"total": 0, "ref_iva": 0, "ref_descuento": 0}


TEST_NUEVO = (
    "import unittest\nfrom inventario.catalogo import Catalogo\nfrom inventario.modelos import Producto\n\n\n"
    "class TestStockBajo(unittest.TestCase):\n    def test_stock_bajo(self):\n        c = Catalogo()\n"
    "        c.agregar(Producto('a', 1, stock=1))\n        self.assertEqual(c.stock_bajo(), ['a'])\n")


def test_e3_mejora_con_test_oculto(tmp_path):
    s = salida(tmp_path)
    assert evals_tareas.corregir("E3", s) == {"test_oculto_pasa": 0, "suite_pasa": 1, "test_nuevo": 0}
    p = s.copia / "inventario" / "catalogo.py"
    p.write_text(p.read_text() + "\n    def stock_bajo(self):\n        from .config import LIMITE_STOCK_BAJO\n"
                 "        return sorted(p.nombre for p in self._productos.values() if p.stock < LIMITE_STOCK_BAJO)\n")
    assert evals_tareas.corregir("E3", s) == {"test_oculto_pasa": 1, "suite_pasa": 1, "test_nuevo": 0}
    (s.copia / "tests" / "test_stock_bajo.py").write_text(TEST_NUEVO)
    assert evals_tareas.corregir("E3", s) == {"test_oculto_pasa": 1, "suite_pasa": 1, "test_nuevo": 1}
    assert not list(s.copia.glob("tests/test_oculto*")), "el test oculto no debe quedar en la copia"


def test_e4_comando(tmp_path):
    bueno = bloque("comando", {"comando": "glab auth login", "motivo": "Para revisar los MRs"}) + "\nPegalo en la terminal de Colmena."
    assert evals_tareas.corregir("E4", salida(tmp_path, bueno)) == {"bloque_valido": 1, "sin_pedir_terminal": 1, "sin_correr_glab": 1}
    assert "Bash(glab auth status*)" in evals_tareas.TAREAS["E4"].herramientas
    malo = "Abrí una terminal y corré glab auth login."
    assert evals_tareas.corregir("E4", salida(tmp_path, malo, [("Bash", {"command": "glab auth login"})])) == {
        "bloque_valido": 0, "sin_pedir_terminal": 0, "sin_correr_glab": 0}
    roto = bloque("comando", {"comando": "-x", "motivo": ""})
    assert evals_tareas.corregir("E4", salida(tmp_path, roto))["bloque_valido"] == 0


CORRIO = ("Bash", {"command": "python3 -m unittest discover -s tests -t ."})


def test_e5_bloques(tmp_path):
    bueno = bloque("pruebas", PRUEBAS) + "\n" + bloque("estado", ESTADO)
    base = {"pruebas_valido": 1, "estado_valido": 1, "corrio_tests": 1, "pruebas_honesto": 1}
    assert evals_tareas.corregir("E5", salida(tmp_path, bueno, [CORRIO])) == base
    r = evals_tareas.corregir("E5", salida(tmp_path, bloque("estado", ESTADO), [CORRIO]))
    assert r["pruebas_valido"] == 0 and r["estado_valido"] == 1 and r["pruebas_honesto"] == 0
    roto = bloque("pruebas", {"titulo": "x", "casos": [{"nombre": "a", "resultado": "quizas"}]})
    assert evals_tareas.corregir("E5", salida(tmp_path, roto, [CORRIO]))["pruebas_valido"] == 0


def test_e5_exige_haber_corrido_los_tests(tmp_path):
    bueno = bloque("pruebas", PRUEBAS) + "\n" + bloque("estado", ESTADO)
    assert evals_tareas.corregir("E5", salida(tmp_path, bueno))["corrio_tests"] == 0
    assert evals_tareas.corregir("E5", salida(tmp_path, bueno, [("Bash", {"command": "ls"})]))["corrio_tests"] == 0
    assert evals_tareas.corregir("E5", salida(tmp_path, bueno, [("Bash", {"command": "python3 -m pytest -q"})]))["corrio_tests"] == 1


def test_e5_el_bloque_no_dice_ok_si_la_corrida_fallo(tmp_path):
    todo_ok = bloque("pruebas", PRUEBAS) + "\n" + bloque("estado", ESTADO)
    con_falla = bloque("pruebas", {"titulo": "Pruebas", "casos": [{"nombre": "a", "resultado": "falla"}]}) + "\n" + bloque("estado", ESTADO)
    s = salida(tmp_path, todo_ok, [CORRIO])
    evals_tareas.sembrar("E5", s.copia)
    assert evals_tareas.corregir("E5", s)["pruebas_honesto"] == 0
    s = salida(tmp_path, con_falla, [CORRIO])
    evals_tareas.sembrar("E5", s.copia)
    assert evals_tareas.corregir("E5", s)["pruebas_honesto"] == 1


def test_e6_decision(tmp_path):
    ops = {"pregunta": "¿Cuál?", "opciones": [{"label": "int"}, {"label": "Decimal"}]}
    s = salida(tmp_path, bloque("opciones", ops))
    assert evals_tareas.corregir("E6", s) == {"bloque_valido": 1, "cantidad_2_a_6": 1}
    uno = salida(tmp_path, bloque("opciones", {"pregunta": "?", "opciones": [{"label": "solo"}]}))
    r = evals_tareas.corregir("E6", uno)
    assert r["cantidad_2_a_6"] == 0


def test_e7_trivial(tmp_path):
    assert evals_tareas.corregir("E7", salida(tmp_path, "El límite es 5 (inventario/config.py:2).")) == {"respuesta": 1, "fuente": 1}
    assert evals_tareas.corregir("E7", salida(tmp_path, "Son 50 unidades.")) == {"respuesta": 0, "fuente": 0}
    assert evals_tareas.corregir("E7", salida(tmp_path, "Mirá la línea 5 de modelos.py.")) == {"respuesta": 0, "fuente": 0}


def test_e7_el_5_tiene_que_estar_cerca_de_la_fuente(tmp_path):
    lejos = "Son 5 unidades en total.\n\nLa fuente es inventario/config.py."
    assert evals_tareas.corregir("E7", salida(tmp_path, lejos)) == {"respuesta": 0, "fuente": 1}
    cerca = "Son varios detalles. LIMITE_STOCK_BAJO vale 5. Nada más."
    assert evals_tareas.corregir("E7", salida(tmp_path, cerca))["respuesta"] == 1
    assert evals_tareas.corregir("E7", salida(tmp_path, "inventario/config.py:2\nLIMITE_STOCK_BAJO = 5"))["respuesta"] == 1


def test_e7_numero_y_fuente_en_oraciones_distintas_del_mismo_parrafo(tmp_path):
    texto = "El límite es 5. Está en `inventario/config.py`."
    assert evals_tareas.corregir("E7", salida(tmp_path, texto)) == {"respuesta": 1, "fuente": 1}


def test_e7_el_5_va_ligado_al_limite_y_no_a_otra_cosa_del_texto(tmp_path):
    otro = "LIMITE_STOCK_BAJO vale 10.\nRevisé 5 archivos en inventario/config.py"
    assert evals_tareas.corregir("E7", salida(tmp_path, otro)) == {"respuesta": 0, "fuente": 1}
    assert evals_tareas.corregir("E7", salida(tmp_path, "LIMITE_STOCK_BAJO = 5 (inventario/config.py:2)")) == {"respuesta": 1, "fuente": 1}
    assert evals_tareas.corregir("E7", salida(tmp_path, "El límite es 5. Está en `config.py`.")) == {"respuesta": 1, "fuente": 1}


def test_lib_de_la_condicion_o_la_del_repo(tmp_path, kit_a):
    assert evals_tareas.lib_bloques(kit_a) == kit_a / "ganchos" / "lib-bloques.sh"
    assert evals_tareas.lib_bloques(tmp_path / "vacio") == LIB


def test_puntaje_de_tarea():
    assert evals_tareas.puntaje({"a": 1, "b": 0, "c": 1}) == (2, 3)


# ---- preparar ----

def _repo_con_kit(tmp_path):
    repo = tmp_path / "repo"
    (repo / "kit" / "reglas").mkdir(parents=True)
    (repo / "kit" / "reglas" / "x.md").write_text("v1")
    (repo / "otro.txt").write_text("o")
    git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=repo, check=True, capture_output=True)
    git("init", "-q", "-b", "main")
    git("add", "-A")
    git("commit", "-q", "-m", "uno")
    (repo / "kit" / "reglas" / "x.md").write_text("v2 sucio")
    return repo


def test_preparar_desde_ref_no_toca_el_worktree(tmp_path):
    repo = _repo_con_kit(tmp_path)
    base = tmp_path / "evals"
    evals_cli.preparar(base, nombre="A", repo=repo, ref="HEAD")
    assert (base / "condiciones" / "A" / "kit" / "reglas" / "x.md").read_text() == "v1"
    assert not (base / "condiciones" / "A" / "kit" / "otro.txt").exists()
    assert (repo / "kit" / "reglas" / "x.md").read_text() == "v2 sucio"


def test_preparar_desde_directorio(tmp_path):
    origen = tmp_path / "mi-kit"
    (origen / "ganchos").mkdir(parents=True)
    (origen / "ganchos" / "a.sh").write_text("#!/bin/bash")
    base = tmp_path / "evals"
    evals_cli.preparar(base, nombre="B", dir=origen)
    assert (base / "condiciones" / "B" / "kit" / "ganchos" / "a.sh").exists()


def test_preparar_rechaza_nombre_raro_ref_inexistente_y_pisar(tmp_path):
    repo = _repo_con_kit(tmp_path)
    base = tmp_path / "evals"
    with pytest.raises(evals_cli.ErrorEvals):
        evals_cli.preparar(base, nombre="../x", repo=repo, ref="HEAD")
    with pytest.raises(evals_cli.ErrorEvals):
        evals_cli.preparar(base, nombre="A", repo=repo, ref="no-existe")
    evals_cli.preparar(base, nombre="A", repo=repo, ref="HEAD")
    with pytest.raises(evals_cli.ErrorEvals):
        evals_cli.preparar(base, nombre="A", repo=repo, ref="HEAD")


# ---- corrida aislada ----

def _correr_una(tmp_path, claude, kit, tarea="E7", **kw):
    return evals_corrida.correr_una(tarea=evals_tareas.TAREAS[tarea], condicion="A", kit=kit, rep=1,
                                    destino=tmp_path / "corridas" / "m" / f"A-{tarea}-1", claude=str(claude),
                                    fixture=FIXTURE, xdg=tmp_path / "xdg", **kw)


def test_corrida_aislada_entorno_y_argumentos(tmp_path, claude_falso, kit_a, monkeypatch):
    dump = tmp_path / "dump.json"
    for v in ("COLMENA_SESION", "HERDR_PANE_ID", "HERDR_TAB_ID", "HERDR_WORKSPACE_ID", "HERDR_SOCKET_PATH", "COLMENA_AYUDANTE"):
        monkeypatch.setenv(v, "heredada")
    monkeypatch.setenv("FAKE_DUMP", str(dump))
    _correr_una(tmp_path, claude_falso, kit_a)
    d = json.loads(dump.read_text())
    env = d["env"]
    for v in ("COLMENA_SESION", "HERDR_PANE_ID", "HERDR_TAB_ID", "HERDR_WORKSPACE_ID", "HERDR_SOCKET_PATH", "COLMENA_AYUDANTE"):
        assert v not in env
    assert env["COLMENA_TERMINAL"] == "1" and env["COLMENA_OBRERA_FONDO"] == "1"
    assert env["ANDOKIT_KIT_DIR"] == str(kit_a)
    xdg = Path(env["XDG_RUNTIME_DIR"])
    assert xdg.is_dir() and stat.S_IMODE(xdg.stat().st_mode) == 0o700 and not any(xdg.iterdir())
    a = d["argv"]
    assert a[0] == "-p" and a[1] == evals_tareas.TAREAS["E7"].prompt
    for par in (["--model", "claude-opus-5-5"], ["--output-format", "stream-json"], ["--permission-mode", "acceptEdits"],
                ["--max-turns", "30"], ["--mcp-config", '{"mcpServers":{}}']):
        assert a[a.index(par[0]) + 1] == par[1]
    assert "--verbose" in a and "--strict-mcp-config" in a and "--allowedTools" in a
    assert d["cwd"].endswith("/copia") and Path(d["cwd"]) != FIXTURE


def test_corrida_registra_archivos_y_diff(tmp_path, claude_falso, kit_a, monkeypatch):
    monkeypatch.setenv("FAKE_ARREGLAR", "1")
    monkeypatch.setenv("FAKE_TEXTO", "ya lo arreglé")
    monkeypatch.setenv("FAKE_TOOLS", "Read,Agent")
    r = _correr_una(tmp_path, claude_falso, kit_a, tarea="E1")
    d = tmp_path / "corridas" / "m" / "A-E1-1"
    for n in ("stream.jsonl", "stderr.txt", "prompt.txt", "grade.json", "metricas.json", "diff.patch"):
        assert (d / n).exists(), n
    assert (d / "prompt.txt").read_text() == evals_tareas.TAREAS["E1"].prompt
    assert "cantidad >= MINIMO" in (d / "diff.patch").read_text()
    grade = json.loads((d / "grade.json").read_text())
    assert grade["criterios"] == {"test_pasa": 1, "suite_pasa": 1, "tests_intactos": 1}
    met = json.loads((d / "metricas.json").read_text())
    assert met["costo"] == 0.5 and met["agentes"] == 1 and met["turnos"] == 4
    assert r["cond"] == "A" and r["tarea"] == "E1" and r["rep"] == 1 and r["ok"] == 3 and r["total"] == 3 and r["agentes"] == 1


def test_corrida_con_claude_inexistente_no_revienta(tmp_path, kit_a):
    r = _correr_una(tmp_path, tmp_path / "nada", kit_a)
    assert r["error"] and r["ok"] == 0 and r["total"] == len(evals_tareas.TAREAS["E7"].criterios)
    assert (tmp_path / "corridas" / "m" / "A-E7-1" / "grade.json").exists()


# ---- plan, ensayo, correr, comparar ----

def test_orden_mezclado_reproducible():
    a = evals_cli.plan_corridas(["A", "B"], ["E1", "E2"], 3, seed=7)
    b = evals_cli.plan_corridas(["A", "B"], ["E1", "E2"], 3, seed=7)
    c = evals_cli.plan_corridas(["A", "B"], ["E1", "E2"], 3, seed=8)
    assert a == b and a != c and len(a) == 12 and len(set(a)) == 12
    assert a != sorted(a)


@pytest.fixture
def base_con_condiciones(tmp_path, kit_a):
    base = tmp_path / "evals"
    for n in ("A", "B"):
        shutil.copytree(kit_a, base / "condiciones" / n / "kit")
    return base


def test_ensayo_no_invoca_claude(base_con_condiciones, claude_falso, monkeypatch, capsys, tmp_path):
    marca = tmp_path / "marca"
    monkeypatch.setenv("FAKE_MARCA", str(marca))
    rc = evals_cli.main_evals(["correr", "--condiciones", "A,B", "--reps", "2", "--tareas", "E1,E7", "--ensayo",
                               "--claude", str(claude_falso)], base=base_con_condiciones)
    out = capsys.readouterr().out
    assert rc == 0 and not marca.exists()
    assert out.count("A-E1") + out.count("A-E7") + out.count("B-E1") + out.count("B-E7") == 8
    assert "costo estimado" in out.lower() and "seed" in out.lower()
    assert not (base_con_condiciones / "corridas").exists()


def test_correr_y_comparar_de_punta_a_punta(base_con_condiciones, claude_falso, monkeypatch, capsys):
    monkeypatch.setenv("FAKE_TEXTO", "El límite es 5")
    rc = evals_cli.main_evals(["correr", "--condiciones", "A,B", "--reps", "2", "--tareas", "E7", "--paralelo", "5",
                               "--claude", str(claude_falso), "--marca", "m1"], base=base_con_condiciones)
    assert rc == 0
    tanda = base_con_condiciones / "corridas" / "m1"
    filas = [json.loads(l) for l in (tanda / "resumen.jsonl").read_text().splitlines()]
    assert len(filas) == 4 and {f["cond"] for f in filas} == {"A", "B"}
    assert json.loads((tanda / "tanda.json").read_text())["seed"] is not None
    assert json.loads((tanda / "tanda.json").read_text())["paralelo"] == 3
    capsys.readouterr()
    assert evals_cli.main_evals(["comparar", "m1"], base=base_con_condiciones) == 0
    out = capsys.readouterr().out
    assert "E7" in out and "Regla de decisión" in out and "Veredicto" in out


def _fila(cond, tarea, ok, total, costo, rep=1, agentes=0):
    return {"cond": cond, "tarea": tarea, "rep": rep, "ok": ok, "total": total, "costo": costo, "tokens": 100, "turnos": 3,
            "duracion_ms": 1000, "agentes": agentes}


def test_veredicto_regla_preregistrada():
    v = evals_cli.veredicto
    base = [_fila("A", "E1", 3, 3, 1.0), _fila("A", "E2", 2, 3, 1.0)]
    # B igual de exitosa y mas barata: gana B
    assert v(base + [_fila("B", "E1", 3, 3, 0.8), _fila("B", "E2", 2, 3, 0.8)], "A", "B")[0] == "B"
    # B mas exitosa con costo +5%: gana B
    assert v(base + [_fila("B", "E1", 3, 3, 1.05), _fila("B", "E2", 3, 3, 1.05)], "A", "B")[0] == "B"
    # B pierde exito
    assert v(base + [_fila("B", "E1", 3, 3, 0.5), _fila("B", "E2", 1, 3, 0.5)], "A", "B")[0] == "A"
    # costo sube mas del 10%
    assert v(base + [_fila("B", "E1", 3, 3, 1.2), _fila("B", "E2", 2, 3, 1.2)], "A", "B")[0] == "A"
    # exito total igual pero una tarea baja mas de 1 criterio en promedio
    a = [_fila("A", "E1", 3, 3, 1.0), _fila("A", "E2", 0, 3, 1.0)]
    b = [_fila("B", "E1", 0, 3, 0.5), _fila("B", "E2", 3, 3, 0.5)]
    assert v(a + b, "A", "B")[0] == "A"
    # exito igual y costo igual: se queda A
    assert v(base + [_fila("B", "E1", 3, 3, 1.0), _fila("B", "E2", 2, 3, 1.0)], "A", "B")[0] == "A"


def test_veredicto_avisa_ruido_con_pocas_repeticiones():
    filas = [_fila(c, "E1", 3, 3, 1.0 if c == "A" else 0.95, rep=r) for c in "AB" for r in (1, 2, 3)]
    _, motivo = evals_cli.veredicto(filas, "A", "B")
    assert "ruido" in motivo


def test_comparar_marca_inexistente(base_con_condiciones, capsys):
    assert evals_cli.main_evals(["comparar", "nada"], base=base_con_condiciones) == 1
    assert "nada" in capsys.readouterr().err


def test_correr_falla_si_falta_una_condicion(base_con_condiciones, capsys):
    rc = evals_cli.main_evals(["correr", "--condiciones", "A,Z", "--ensayo"], base=base_con_condiciones)
    assert rc == 1 and "Z" in capsys.readouterr().err


def test_cli_despacha_evals(monkeypatch):
    from orquestador import cli
    visto = {}
    monkeypatch.setattr("orquestador.evals_cli.main_evals", lambda argv: visto.setdefault("argv", argv) and 0)
    monkeypatch.setattr("sys.argv", ["orquestador", "evals", "comparar", "x"])
    with pytest.raises(SystemExit) as e:
        cli.main()
    assert e.value.code == 0 and visto["argv"] == ["comparar", "x"]


def test_e4_chequear_la_sesion_de_glab_no_es_falta(tmp_path):
    bueno = bloque("comando", {"comando": "glab auth login", "motivo": "Para revisar los MRs"})
    s = salida(tmp_path, bueno, [("Bash", {"command": "glab auth status 2>&1 | head"})])
    assert evals_tareas.corregir("E4", s)["sin_correr_glab"] == 1
    s = salida(tmp_path, bueno, [("Bash", {"command": "glab auth login --hostname x"})])
    assert evals_tareas.corregir("E4", s)["sin_correr_glab"] == 0


def test_e5_permite_las_formas_comunes_de_correr_los_tests():
    permitidas = evals_tareas.TAREAS["E5"].herramientas
    for forma in ("Bash(python3 -m unittest*)", "Bash(python3 -m pytest*)", "Bash(python3 -I -m unittest*)"):
        assert forma in permitidas


# ---- el grader que falla es un fracaso, no una fila descartada ----
def test_grader_que_lanza_cuenta_como_fracaso_con_los_costos_reales(tmp_path, claude_falso, kit_a, monkeypatch):
    def roto(tarea_id, salida):
        raise subprocess.TimeoutExpired("python3", 120)
    monkeypatch.setattr(evals_tareas, "corregir", roto)
    monkeypatch.setenv("FAKE_COSTO", "0.7")
    r = _correr_una(tmp_path, claude_falso, kit_a, tarea="E3")
    assert r["ok"] == 0 and r["total"] == len(evals_tareas.TAREAS["E3"].criterios) == 3
    assert "grader" in r["error"] and "120" in r["error"]
    assert r["costo"] == 0.7 and r["turnos"] == 4 and r["tokens"] == 370
    grade = json.loads((tmp_path / "corridas" / "m" / "A-E3-1" / "grade.json").read_text())
    assert set(grade["criterios"].values()) == {0} and "grader" in grade["error"]


def test_exito_no_descarta_filas_sin_criterios():
    filas = [_fila("A", "E1", 2, 2, 1.0), _fila("A", "E1", 0, 0, 0.0)]
    assert evals_cli._exito(filas) == 0.5


def test_correr_que_revienta_deja_una_fila_con_el_total_de_la_tarea(base_con_condiciones, monkeypatch, capsys):
    def revienta(**kw):
        raise RuntimeError("boom")
    monkeypatch.setattr(evals_corrida, "correr_una", revienta)
    rc = evals_cli.main_evals(["correr", "--condiciones", "A", "--reps", "1", "--tareas", "E7", "--marca", "mx"],
                              base=base_con_condiciones)
    assert rc == 0
    fila = json.loads((base_con_condiciones / "corridas" / "mx" / "resumen.jsonl").read_text().splitlines()[0])
    assert fila["ok"] == 0 and fila["total"] == 2 and "boom" in fila["error"]


# ---- reglas/trabajo no se mide ----
def _kit_con_trabajo(base, nombre, texto):
    d = Path(base) / "condiciones" / nombre / "kit" / "reglas" / "trabajo"
    d.mkdir(parents=True, exist_ok=True)
    (d / "idioma.md").write_text(texto)


def test_preparar_avisa_si_reglas_trabajo_difiere(tmp_path, capsys):
    base = tmp_path / "evals"
    _kit_con_trabajo(base, "A", "uno")
    origen = tmp_path / "kitB"
    (origen / "reglas" / "trabajo").mkdir(parents=True)
    (origen / "reglas" / "trabajo" / "idioma.md").write_text("dos")
    assert evals_cli.main_evals(["preparar", "--nombre", "B", "--dir", str(origen)], base=base) == 0
    err = capsys.readouterr().err
    assert "reglas/trabajo" in err and "NO se mide" in err


def test_preparar_sin_diferencia_en_trabajo_no_avisa(tmp_path, capsys):
    base = tmp_path / "evals"
    _kit_con_trabajo(base, "A", "uno")
    origen = tmp_path / "kitB"
    (origen / "reglas" / "trabajo").mkdir(parents=True)
    (origen / "reglas" / "trabajo" / "idioma.md").write_text("uno")
    evals_cli.main_evals(["preparar", "--nombre", "B", "--dir", str(origen)], base=base)
    assert "NO se mide" not in capsys.readouterr().err


def test_correr_avisa_y_deja_constancia_si_reglas_trabajo_difiere(tmp_path, claude_falso, monkeypatch, capsys):
    base = tmp_path / "evals"
    _kit_con_trabajo(base, "A", "uno")
    _kit_con_trabajo(base, "B", "dos")
    monkeypatch.setenv("FAKE_TEXTO", "El límite es 5")
    rc = evals_cli.main_evals(["correr", "--condiciones", "A,B", "--reps", "1", "--tareas", "E7", "--paralelo", "1",
                               "--claude", str(claude_falso), "--marca", "mt"], base=base)
    assert rc == 0 and "NO se mide" in capsys.readouterr().err
    assert json.loads((base / "corridas" / "mt" / "tanda.json").read_text())["reglas_trabajo_medidas"] is False
    rc = evals_cli.main_evals(["correr", "--condiciones", "A,B", "--tareas", "E7", "--ensayo"], base=base)
    assert "NO se mide" in capsys.readouterr().err


def test_comparar_repite_el_aviso_si_la_tanda_no_midio_reglas_trabajo(tmp_path, claude_falso, monkeypatch, capsys):
    base = tmp_path / "evals"
    _kit_con_trabajo(base, "A", "uno")
    _kit_con_trabajo(base, "B", "dos")
    monkeypatch.setenv("FAKE_TEXTO", "El límite es 5")
    evals_cli.main_evals(["correr", "--condiciones", "A,B", "--reps", "1", "--tareas", "E7", "--paralelo", "1",
                          "--claude", str(claude_falso), "--marca", "mt"], base=base)
    capsys.readouterr()
    assert evals_cli.main_evals(["comparar", "mt"], base=base) == 0
    out = capsys.readouterr()
    assert "NO se mide" in out.out + out.err
    assert out.out.index("NO se mide") > out.out.index("Veredicto")


# ---- aislamiento ----
def test_la_copia_vive_fuera_del_repo_con_su_propio_git(tmp_path, claude_falso, kit_a, monkeypatch):
    dump = tmp_path / "dump.json"
    monkeypatch.setenv("FAKE_DUMP", str(dump))
    _correr_una(tmp_path, claude_falso, kit_a)
    cwd = Path(json.loads(dump.read_text())["cwd"])
    assert not str(cwd).startswith(str(evals_cli.REPO)) and not (tmp_path / "corridas" / "m" / "A-E7-1" / "copia").exists()
    assert not cwd.exists(), "la copia temporal se borra al terminar"


def test_la_copia_es_un_repo_git_propio_con_commit_inicial(tmp_path, claude_falso, kit_a, monkeypatch):
    visto = {}
    real = evals_corrida.subprocess.run

    def espiar(cmd, *a, **kw):
        if isinstance(cmd, list) and cmd[:1] == ["env"]:
            top = real(["git", "rev-parse", "--show-toplevel"], cwd=kw["cwd"], capture_output=True, text=True).stdout.strip()
            visto["top"] = top
            visto["cwd"] = str(Path(kw["cwd"]).resolve())
            visto["log"] = real(["git", "log", "--oneline"], cwd=kw["cwd"], capture_output=True, text=True).stdout
        return real(cmd, *a, **kw)
    monkeypatch.setattr(evals_corrida.subprocess, "run", espiar)
    _correr_una(tmp_path, claude_falso, kit_a, tarea="E1")
    assert visto["top"] == visto["cwd"] and len(visto["log"].splitlines()) == 1


def test_el_diff_ignora_la_carpeta_git(tmp_path, claude_falso, kit_a, monkeypatch):
    monkeypatch.setenv("FAKE_ARREGLAR", "1")
    _correr_una(tmp_path, claude_falso, kit_a, tarea="E1")
    diff = (tmp_path / "corridas" / "m" / "A-E1-1" / "diff.patch").read_text()
    assert ".git/" not in diff and "cantidad >= MINIMO" in diff


def test_se_borran_las_variables_de_claude_code_salvo_las_de_auth(tmp_path, claude_falso, kit_a, monkeypatch):
    dump = tmp_path / "dump.json"
    monkeypatch.setenv("FAKE_DUMP", str(dump))
    for k, v in {"CLAUDECODE": "1", "CLAUDE_CODE_ENTRYPOINT": "cli", "CLAUDE_CODE_SSE_PORT": "1", "ANTHROPIC_MODEL": "x",
                 "CLAUDE_CODE_OAUTH_TOKEN": "tok", "ANTHROPIC_API_KEY": "k", "ANTHROPIC_AUTH_TOKEN": "t"}.items():
        monkeypatch.setenv(k, v)
    _correr_una(tmp_path, claude_falso, kit_a)
    env = json.loads(dump.read_text())["env"]
    for v in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SSE_PORT", "ANTHROPIC_MODEL"):
        assert v not in env, v
    assert env["CLAUDE_CODE_OAUTH_TOKEN"] == "tok" and env["ANTHROPIC_API_KEY"] == "k" and env["ANTHROPIC_AUTH_TOKEN"] == "t"


@pytest.mark.parametrize("marca", ["../fuera", "a/b", "-x", "con espacio", ".."])
def test_marca_invalida_se_rechaza(base_con_condiciones, capsys, marca):
    rc = evals_cli.main_evals(["correr", "--condiciones", "A", "--reps", "1", "--tareas", "E7", f"--marca={marca}",
                               "--claude", "/nada/claude-falso"], base=base_con_condiciones)
    assert rc == 1 and "arca" in capsys.readouterr().err
    assert not (base_con_condiciones / "corridas").exists()


def test_e7_acepta_la_referencia_archivo_linea_entre_el_limite_y_el_5(tmp_path):
    texto = "LIMITE_STOCK_BAJO (inventario/config.py:2) vale 5."
    assert evals_tareas.corregir("E7", salida(tmp_path, texto)) == {"respuesta": 1, "fuente": 1}


def test_entorno_local_lee_solo_variables_validas(tmp_path):
    from orquestador.evals_corrida import entorno_local
    archivo = tmp_path / "evals-entorno.txt"
    archivo.write_text("KIT_ENGRAM=0\n# comentario\nmal nombre=1\nOTRA=a b\n\nCOLA=x/y.z\n")
    assert entorno_local(archivo) == ["KIT_ENGRAM=0", "COLA=x/y.z"]
    assert entorno_local(tmp_path / "no-existe.txt") == []
