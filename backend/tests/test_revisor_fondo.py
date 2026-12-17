"""Revisor independiente de fondo: solo lectura, en una copia descartable y con su propio cupo."""
import asyncio
import json
import os

import pytest

from orquestador import config
from orquestador import cursor_runner as cr
from orquestador.cursor_runner import CursorRunner, armar_pedido_revisor, texto_fin
from orquestador.dominio import TraspasoError
from tests.test_cursor_runner import Entorno, Fabrica, _git, repo  # noqa: F401

ORIGEN = {"tipo": "claude", "session_id": "s1", "pane_id": "w1:p1", "nombre": "PS9"}


def run(coro):
    return asyncio.run(coro)


def revisor(env, carpeta, **kw):
    args = dict(carpeta=str(carpeta), pedido="que ande", base="HEAD~1", tests="pytest: 12 ok", origen=ORIGEN, ia="codex")
    args.update(kw)
    return env.runner.lanzar_revisor(**args)


def ramas(repo):
    return _git(repo, "branch", "--list")


async def abortar(env):
    for t in env.tareas:
        t.cancel()
    await asyncio.gather(*env.tareas, return_exceptions=True)
    await asyncio.sleep(0)


def en_loop(fn):
    async def corrida():
        return await fn()
    return run(corrida())


def test_revisor_codex_solo_lectura_y_copia_borrada(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo)
        argv = env.fabrica.llamadas[0]["argv"]
        assert "read-only" in argv
        assert "git diff HEAD~1...HEAD" in env.fabrica.llamadas[0]["stdin"]
        assert r["estado"] == "corriendo" and r["ia"] == "codex"
        ruta = env.runner.get(r["id"])["ruta"]
        assert os.path.isdir(ruta) and "revisor/" in ramas(repo)
        await env.terminar_todo()
        t = env.runner.get(r["id"])
        assert t["tipo"] == "revisor" and t["estado"] == "ok" and not os.path.exists(t["ruta"])
        assert "revisor/" not in ramas(repo)
        assert env.worktrees.todas() == []
        assert "Revisor independiente (Codex)" in texto_fin(t)
        assert "abeja" not in env.avisos[0][0]
        return env
    en_loop(caso)


def test_copia_se_borra_aunque_el_cli_escribio(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=Fabrica(tocar=["sucio.txt"], codigo=1))
        r = await revisor(env, repo)
        await env.terminar_todo()
        t = env.runner.get(r["id"])
        assert t["estado"] == "error" and not os.path.exists(t["ruta"]) and "revisor/" not in ramas(repo)
    en_loop(caso)


def test_borrado_solo_toca_lo_propio(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo)
        _git(repo, "branch", "revisor/ajena0")
        t = env.runner.get(r["id"])
        # un registro adulterado apunta a la rama del usuario: no se borra nada
        env.runner._items[r["id"]]["rama"] = "feature/trabajo"
        env.runner._borrar_copia_revisor(env.runner._items[r["id"]])
        assert "feature/trabajo" in ramas(repo) and os.path.isdir(t["ruta"])
        env.runner._items[r["id"]]["rama"] = t["rama"]
        await env.terminar_todo()
        assert "revisor/ajena0" in ramas(repo) and not os.path.exists(t["ruta"])
    en_loop(caso)


def test_pedido_del_revisor_trae_diff_y_tests():
    p = armar_pedido_revisor("que ande", "main", "pytest: 12 ok", "/copia/diff.txt")
    assert "git diff main...HEAD" in p and "pytest: 12 ok" in p and "archivo:línea" in p
    assert "/copia/diff.txt" in p


def test_revisor_recibe_el_diff_generado_por_colmena(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo)
        ruta = env.runner.get(r["id"])["ruta"]
        archivo = os.path.join(ruta, cr.DIFF_REVISOR)
        contenido = open(archivo, encoding="utf-8").read()
        assert "+++ b/b.txt" in contenido and "a.txt" not in contenido
        assert archivo in env.fabrica.llamadas[0]["stdin"]
        await env.terminar_todo()
    en_loop(caso)


def test_diff_del_revisor_respeta_el_tope_y_avisa(tmp_path, repo, monkeypatch):
    (repo / "grande.txt").write_text("linea larga\n" * 5000)
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "grande")
    monkeypatch.setattr(cr, "MAX_DIFF_REVISOR", 1000)

    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo, base="HEAD~2")
        archivo = os.path.join(env.runner.get(r["id"])["ruta"], cr.DIFF_REVISOR)
        datos = open(archivo, "rb").read()
        assert len(datos) < 1000 + 300 and "se cortó".encode() in datos
        await env.terminar_todo()
    en_loop(caso)


def test_texto_fin_revisor_dentro_del_tope(tmp_path, repo):
    t = {"tipo": "revisor", "ia": "cursor", "estado": "ok", "resumen": "x" * 5000}
    texto = texto_fin(t)
    assert len(texto) <= cr.MAX_TEXT and "Revisor independiente (Cursor) con código 0" in texto
    assert "hallazgos del revisor" in texto
    assert texto_fin({"tipo": "obrera", "ia": "cursor", "nombre": "n", "estado": "ok"}).startswith("Colmena: terminó la")


def test_revisor_con_claude_400(tmp_path, repo):
    env = Entorno(tmp_path, repo)
    with pytest.raises(TraspasoError, match="subagente") as e:
        en_loop(lambda: revisor(env, repo, ia="claude"))
    assert e.value.status == 400


@pytest.fixture
def repo_colmena(repo, monkeypatch):
    monkeypatch.setattr(config, "REPO_ROOT", repo)
    return repo


def test_revisor_acepta_el_repo_de_colmena_y_borra_su_copia(tmp_path, repo_colmena):
    async def caso():
        env = Entorno(tmp_path, repo_colmena)
        r = await revisor(env, repo_colmena)
        assert r["estado"] == "corriendo"
        await env.terminar_todo()
        assert not os.path.exists(env.runner.get(r["id"])["ruta"]) and "revisor/" not in ramas(repo_colmena)
    en_loop(caso)


def test_las_obreras_siguen_rechazando_el_repo_de_colmena(tmp_path, repo_colmena):
    env = Entorno(tmp_path, repo_colmena)
    with pytest.raises(TraspasoError, match="propio repo"):
        en_loop(lambda: env.lanzar(repo_colmena, ia="cursor"))


@pytest.mark.parametrize("base", ["--output=/tmp/x", "a b", "-p", "no-existe-esta-rama", "", "HEAD..main", "@{-1}", "HEAD:a.txt"])
def test_revisor_base_invalida_no_deja_copia(tmp_path, repo, base):
    env = Entorno(tmp_path, repo)
    antes = _git(repo, "worktree", "list")
    with pytest.raises(TraspasoError) as e:
        en_loop(lambda: revisor(env, repo, base=base))
    assert e.value.status == 400 and _git(repo, "worktree", "list") == antes
    assert "revisor/" not in ramas(repo) and env.worktrees.todas() == [] and env.fabrica.llamadas == []


def test_cupo_del_revisor_aparte_de_las_obreras(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=Fabrica(codigo=None))
        await env.lanzar(repo, nombre="o1", ia="cursor")
        await env.lanzar(repo, nombre="o2", ia="cursor")
        with pytest.raises(TraspasoError):
            await env.lanzar(repo, nombre="o3", ia="cursor")
        assert (await revisor(env, repo))["estado"] == "corriendo"
        await revisor(env, repo)
        with pytest.raises(TraspasoError) as e:
            await revisor(env, repo)
        assert e.value.status == 429 and e.value.extra["retry_after"] >= 1
        assert env.runner.corriendo() == 2
        await abortar(env)
    en_loop(caso)


def test_cupo_por_hora_del_revisor(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        for i in range(cr.MAX_REVISORES_HORA):
            await revisor(env, repo, origen={**ORIGEN, "session_id": f"s{i}", "pane_id": f"w{i}:p1"})
            await env.terminar_todo()
        with pytest.raises(TraspasoError) as e:
            await revisor(env, repo)
        assert e.value.status == 429 and str(e.value) == f"Ya se lanzaron {cr.MAX_REVISORES_HORA} Revisores en la última hora"
    en_loop(caso)


def test_revisor_interrumpido_al_arrancar_borra_su_copia(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=Fabrica(codigo=None))
        r = await revisor(env, repo)
        ruta = env.runner.get(r["id"])["ruta"]
        nuevo = Entorno(tmp_path, repo)
        nuevo.runner = CursorRunner(env.data, env.worktrees, lambda: [str(tmp_path)], spawn=lambda c: None,
                                    proceso=env.fabrica, buscar=lambda ia: "/opt/bin/x")
        await nuevo.runner.al_arrancar()
        assert nuevo.runner.get(r["id"])["estado"] == "interrumpido"
        assert not os.path.exists(ruta) and "revisor/" not in ramas(repo) and env.worktrees.todas() == []
        await abortar(env)
    en_loop(caso)


def test_registro_con_ia_o_tipo_desconocidos_se_normaliza(tmp_path, repo):
    env = Entorno(tmp_path, repo)
    d = env.data / "cursor"
    d.mkdir(parents=True, exist_ok=True)
    base = {"estado": "ok", "nombre": "n", "ruta": "/x", "rama": "r", "base": "b", "origen": {}, "archivos": []}
    items = [{**base, "id": "a" * 32, "ia": "zzz", "tipo": "otro"},
             {**base, "id": "b" * 32, "ia": ["x"], "tipo": 7},
             {**base, "id": "c" * 32, "ia": "codex", "tipo": "revisor"}]
    (d / "trabajadores.json").write_text(json.dumps({"v": 1, "trabajadores": items}))
    runner = CursorRunner(env.data, env.worktrees, lambda: [], spawn=lambda c: None)
    assert (runner.get("a" * 32)["ia"], runner.get("a" * 32)["tipo"]) == ("cursor", "obrera")
    assert (runner.get("b" * 32)["ia"], runner.get("b" * 32)["tipo"]) == ("cursor", "obrera")
    assert (runner.get("c" * 32)["ia"], runner.get("c" * 32)["tipo"]) == ("codex", "revisor")
    assert "abeja" in texto_fin(runner.get("a" * 32))


def test_revisor_con_modelo_invalido_400_sin_copia(tmp_path, repo):
    env = Entorno(tmp_path, repo)
    with pytest.raises(TraspasoError) as e:
        en_loop(lambda: revisor(env, repo, modelo="--yolo"))
    assert e.value.status == 400 and "revisor/" not in ramas(repo) and env.worktrees.todas() == []


def test_revisor_con_ia_no_hasheable_400(tmp_path, repo):
    env = Entorno(tmp_path, repo)
    with pytest.raises(TraspasoError) as e:
        en_loop(lambda: revisor(env, repo, ia=["codex"]))
    assert e.value.status == 400


def test_copia_que_no_se_pudo_borrar_queda_en_el_registro(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo)
        t = env.runner.get(r["id"])
        _git(repo, "worktree", "lock", t["ruta"])
        await env.terminar_todo()
        assert os.path.isdir(t["ruta"]) and t["rama"] in ramas(repo)
        assert [e["ruta"] for e in env.worktrees.todas()] == [t["ruta"]]
        _git(repo, "worktree", "unlock", t["ruta"])
        nuevo = CursorRunner(env.data, env.worktrees, lambda: [str(tmp_path)], spawn=lambda c: None)
        await nuevo.al_arrancar()
        assert not os.path.exists(t["ruta"]) and env.worktrees.todas() == []
    en_loop(caso)


def test_cancelar_mientras_se_prepara_la_copia_no_deja_nada(tmp_path, repo):
    import threading

    async def caso():
        env = Entorno(tmp_path, repo)
        entro, soltar, termino = threading.Event(), threading.Event(), threading.Event()
        real = env.runner._preparar_copia_revisor

        def lenta(carpeta):
            entro.set()
            soltar.wait()
            try:
                return real(carpeta)
            finally:
                termino.set()

        env.runner._preparar_copia_revisor = lenta
        tarea = asyncio.ensure_future(revisor(env, repo))
        await asyncio.to_thread(entro.wait)
        tarea.cancel()
        soltar.set()
        with pytest.raises(asyncio.CancelledError):
            await tarea
        await asyncio.to_thread(termino.wait)
        assert "revisor/" not in ramas(repo) and env.worktrees.todas() == []
        assert _git(repo, "worktree", "list").count("revisor-") == 0
    en_loop(caso)


def test_revisor_terminado_con_copia_en_registro_se_borra_al_arrancar(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        r = await revisor(env, repo)
        t = env.runner.get(r["id"])
        env.runner._borrar_copia_revisor = lambda t: None  # el backend murió antes de borrar
        await env.terminar_todo()
        assert os.path.isdir(t["ruta"])
        nuevo = CursorRunner(env.data, env.worktrees, lambda: [str(tmp_path)], spawn=lambda c: None)
        await nuevo.al_arrancar()
        assert not os.path.exists(t["ruta"]) and "revisor/" not in ramas(repo) and env.worktrees.todas() == []
    en_loop(caso)


# ---- dos rondas: la segunda revisa solo los arreglos ----
class FabricaRevisorCodex(Fabrica):
    """Como codex: deja el último mensaje (los hallazgos) en --output-last-message; el texto cambia por llamada."""

    def __init__(self, textos):
        super().__init__(salida=b"")
        self.textos = list(textos)

    async def __call__(self, *argv, **kw):
        proc = await super().__call__(*argv, **kw)
        with open(argv[argv.index("--output-last-message") + 1], "w") as fh:
            fh.write(self.textos.pop(0))
        return proc


HALLAZGO = "b.txt:1 grave: falta validar\nHALLAZGOS: graves=1 menores=2"
LIMPIO = "Sin hallazgos\nHALLAZGOS: graves=0 menores=0"


def _commit(repo, nombre="c.txt"):
    (repo / nombre).write_text("arreglo")
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", f"arregla {nombre}")


async def _ronda(env, repo, **kw):
    r = await revisor(env, repo, **kw)
    ruta = env.runner.get(r["id"])["ruta"]
    diff = open(os.path.join(ruta, cr.DIFF_REVISOR), encoding="utf-8").read()
    await env.terminar_todo()
    return r, diff


def test_ronda_2_revisa_solo_los_arreglos_y_trae_los_hallazgos_de_la_1(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO]))
        r1, diff1 = await _ronda(env, repo)
        assert r1["ronda"] == 1 and "+++ b/b.txt" in diff1
        assert "ronda 1" in texto_fin(env.runner.get(r1["id"])) and "pedí la ronda 2" in texto_fin(env.runner.get(r1["id"]))
        _commit(repo)
        r2, diff2 = await _ronda(env, repo)
        assert r2["ronda"] == 2
        assert "+++ b/c.txt" in diff2 and "b.txt" not in diff2
        stdin = env.fabrica.llamadas[1]["stdin"]
        assert "b.txt:1 grave: falta validar" in stdin and "ronda 2" in stdin and "resolvieron" in stdin
        fin = texto_fin(env.runner.get(r2["id"]))
        assert "no hay más rondas" in fin and "pedí la ronda 2" not in fin
    en_loop(caso)


def test_prompt_de_la_ronda_1_clasifica_grave_o_menor(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo)
        await revisor(env, repo)
        stdin = env.fabrica.llamadas[0]["stdin"]
        assert "grave" in stdin and "menor" in stdin and "archivo:línea" in stdin and "resolvieron" not in stdin
        await env.terminar_todo()
    en_loop(caso)


def test_tercera_llamada_se_rechaza_sin_ronda_3(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, HALLAZGO]))
        await _ronda(env, repo)
        _commit(repo, "c.txt")
        await _ronda(env, repo)
        antes = _git(repo, "worktree", "list")
        with pytest.raises(TraspasoError) as e:
            await revisor(env, repo)
        assert e.value.status == 423 and "no hay ronda 3" in str(e.value)
        assert _git(repo, "worktree", "list") == antes and len(env.fabrica.llamadas) == 2
    en_loop(caso)


def test_ronda_1_limpia_no_abre_ronda_2(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([LIMPIO, LIMPIO]))
        r1, _ = await _ronda(env, repo, base="main")
        fin = texto_fin(env.runner.get(r1["id"]))
        assert "no hay más rondas" in fin and "pedí la ronda 2" not in fin
        _commit(repo)
        r2, diff2 = await _ronda(env, repo, base="main")
        assert r2["ronda"] == 1 and "+++ b/b.txt" in diff2
    en_loop(caso)


@pytest.mark.parametrize("cambio", ["base", "rama", "24h"])
def test_el_estado_de_rondas_se_reinicia(tmp_path, repo, cambio):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, HALLAZGO]))
        await _ronda(env, repo)
        kw = {}
        if cambio == "base":
            kw["base"] = "HEAD~2"
        elif cambio == "rama":
            _git(repo, "checkout", "-q", "-b", "feature/otra")
        else:
            for e in env.runner._rondas.values():
                e["ts"] -= 25 * 3600
        _commit(repo)
        if cambio == "base":
            kw["base"] = "main"
        r2, _ = await _ronda(env, repo, **kw)
        assert r2["ronda"] == 1
    en_loop(caso)


def test_otra_sesion_no_hereda_la_ronda(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, HALLAZGO]))
        await _ronda(env, repo)
        _commit(repo)
        r2, _ = await _ronda(env, repo, origen={**ORIGEN, "session_id": "otra", "pane_id": "w9:p9"})
        assert r2["ronda"] == 1
    en_loop(caso)


def test_ronda_que_fallo_no_gasta_la_2(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, ""]))
        await _ronda(env, repo)
        _commit(repo)
        env.fabrica.codigo = 1
        await _ronda(env, repo)
        env.fabrica.codigo = 0
        env.fabrica.textos.append(LIMPIO)
        r3, diff = await _ronda(env, repo)
        assert r3["ronda"] == 2 and "+++ b/c.txt" in diff
    en_loop(caso)


def test_linea_fija_decide_y_el_mensaje_trae_los_conteos(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO]))
        r1, _ = await _ronda(env, repo)
        fin = texto_fin(env.runner.get(r1["id"]))
        assert "graves=1" in fin and "menores=2" in fin and "pedí la ronda 2" in fin
        assert "HALLAZGOS: graves=N menores=M" in env.fabrica.llamadas[0]["stdin"]
        _commit(repo)
        r2, _ = await _ronda(env, repo)
        fin2 = texto_fin(env.runner.get(r2["id"]))
        assert "graves=0" in fin2 and "no hay más rondas" in fin2
    en_loop(caso)


@pytest.mark.parametrize("texto", ["Sin hallazgos", "todo bien\nHALLAZGOS: graves=x menores=1", "HALLAZGOS: graves=0"])
def test_sin_linea_parseable_cuenta_como_con_hallazgos(tmp_path, repo, texto):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([texto, LIMPIO]))
        r1, _ = await _ronda(env, repo)
        assert "pedí la ronda 2" in texto_fin(env.runner.get(r1["id"]))
        _commit(repo)
        r2, _ = await _ronda(env, repo)
        assert r2["ronda"] == 2
    en_loop(caso)


def test_linea_al_final_de_un_resumen_largo_no_se_pierde(tmp_path, repo):
    largo = "x" * 6000 + "\nHALLAZGOS: graves=0 menores=0"
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([largo]))
        r1, _ = await _ronda(env, repo)
        assert "pedí la ronda 2" not in texto_fin(env.runner.get(r1["id"]))
    en_loop(caso)


def test_rondas_sobreviven_al_reinicio_y_se_podan(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, HALLAZGO]))
        await _ronda(env, repo)
        _commit(repo)

        def reiniciado():
            return Entorno(tmp_path, repo, fabrica=env.fabrica)
        env2 = reiniciado()
        r2, diff2 = await _ronda(env2, repo)
        assert r2["ronda"] == 2 and "b.txt" not in diff2
        env3 = reiniciado()
        with pytest.raises(TraspasoError) as e:
            await revisor(env3, repo)
        assert e.value.status == 423
        # entradas de más de 24 h se podan al cargar
        for k in env3.runner._rondas.values():
            k["ts"] -= 25 * 3600
        env3.runner._guardar_rondas()
        assert reiniciado().runner._rondas == {}
    en_loop(caso)


# ---- el ciclo termina con la ronda 2 ----
def test_tramo_nuevo_despues_de_la_ronda_2_arranca_un_ciclo_nuevo(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, HALLAZGO, HALLAZGO, LIMPIO]))
        await _ronda(env, repo, base="main")
        _commit(repo, "c.txt")
        await _ronda(env, repo, base="main")
        _commit(repo, "d.txt")
        r3, diff3 = await _ronda(env, repo, base="main")
        assert r3["ronda"] == 1 and "+++ b/b.txt" in diff3 and "+++ b/d.txt" in diff3
        _commit(repo, "e.txt")
        r4, diff4 = await _ronda(env, repo, base="main")
        assert r4["ronda"] == 2 and "+++ b/e.txt" in diff4 and "d.txt" not in diff4
    en_loop(caso)


def test_ronda_2_limpia_tambien_cierra_el_ciclo(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO, HALLAZGO]))
        await _ronda(env, repo, base="main")
        _commit(repo)
        await _ronda(env, repo, base="main")
        with pytest.raises(TraspasoError) as e:
            await revisor(env, repo, base="main")
        assert e.value.status == 423
        _commit(repo, "d.txt")
        r3, _ = await _ronda(env, repo, base="main")
        assert r3["ronda"] == 1
    en_loop(caso)


def test_con_head_desprendido_la_ronda_2_existe(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO]))
        _git(repo, "checkout", "-q", "--detach")
        await _ronda(env, repo, base="main")
        _commit(repo)
        r2, diff2 = await _ronda(env, repo, base="main")
        assert r2["ronda"] == 2 and "+++ b/c.txt" in diff2 and "b.txt" not in diff2
    en_loop(caso)


def test_rebase_o_amend_con_la_misma_base_es_ronda_2_sobre_todo_el_diff(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO]))
        await _ronda(env, repo, base="main")
        _git(repo, "reset", "-q", "--hard", "HEAD~1")
        _commit(repo, "z.txt")
        r2, diff2 = await _ronda(env, repo, base="main")
        assert r2["ronda"] == 2 and "+++ b/z.txt" in diff2
        assert "b.txt:1 grave: falta validar" in env.fabrica.llamadas[1]["stdin"]
    en_loop(caso)


def test_la_ronda_sigue_con_otro_session_id_y_desde_una_subcarpeta(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, LIMPIO]))
        await _ronda(env, repo)
        _commit(repo)
        sub = repo / "sub"
        sub.mkdir()
        r2, _ = await _ronda(env, sub, origen={**ORIGEN, "session_id": "tras-clear"})
        assert r2["ronda"] == 2
    en_loop(caso)


def _reiniciar(env, tmp_path):
    return CursorRunner(env.data, env.worktrees, lambda: [str(tmp_path)], spawn=lambda c: c.close(),
                        proceso=env.fabrica, buscar=lambda ia: "/opt/bin/x")


def test_ronda_2_interrumpida_por_un_reinicio_permite_reintentar_la_2(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([HALLAZGO, "", LIMPIO]))
        await _ronda(env, repo, base="main")
        _commit(repo)
        env.fabrica.codigo = None
        await revisor(env, repo, base="main")
        env.fabrica.codigo = 0
        nuevo = _reiniciar(env, tmp_path)
        await nuevo.al_arrancar()
        r2 = await nuevo.lanzar_revisor(carpeta=str(repo), pedido="x", base="main", tests="", origen=ORIGEN, ia="codex")
        assert r2["ronda"] == 2
        await abortar(env)
    en_loop(caso)


def test_ronda_1_interrumpida_permite_reintentar_la_1(tmp_path, repo):
    async def caso():
        env = Entorno(tmp_path, repo, fabrica=FabricaRevisorCodex([""]))
        env.fabrica.codigo = None
        await revisor(env, repo, base="main")
        env.fabrica.codigo = 0
        env.fabrica.textos.append(HALLAZGO)
        nuevo = _reiniciar(env, tmp_path)
        await nuevo.al_arrancar()
        r = await nuevo.lanzar_revisor(carpeta=str(repo), pedido="x", base="main", tests="", origen=ORIGEN, ia="codex")
        assert r["ronda"] == 1
        await abortar(env)
    en_loop(caso)
