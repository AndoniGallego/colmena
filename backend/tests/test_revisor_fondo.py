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
        assert "Obrera" not in env.avisos[0][0]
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
        for _ in range(cr.MAX_REVISORES_HORA):
            await revisor(env, repo)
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
    assert "Obrera" in texto_fin(runner.get("a" * 32))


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
