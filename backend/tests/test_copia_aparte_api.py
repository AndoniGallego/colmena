"""Nueva tarea con base «rama de una sesión»: la copia nace del HEAD de esa sesión y queda registrada."""
import pytest

from test_nueva_tarea import _git, repo  # noqa: F401
from test_nueva_tarea_ticket import _confiar, _con_setup, authed_mux, mux_enchufe  # noqa: F401

PANE = "w9:p1"


@pytest.fixture
def origen(repo, app, cfg):
    """El repo queda en feature/o con un commit que main no tiene; la sesión PANE trabaja ahí."""
    cfg.plan_cwds = [str(repo)]
    _git(repo, "checkout", "-q", "-b", "feature/o")
    (repo / "o.txt").write_text("o")
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "en origen")
    app.state.tacciones.cwd_de_pane = lambda pane: (str(repo), "Sesión Uno", "s-uno") if pane == PANE else None
    return repo


def _post(c, repo, **kw):
    cuerpo = {"id": "copia0001", "repo": str(repo), "tarea": "probar el borde izquierdo", "base": "mi_rama",
              "base_pane": PANE}
    cuerpo.update(kw)
    return c.post("/api/terminales/nueva-tarea", json=cuerpo)


def test_copia_nace_del_head_de_la_sesion_con_rama_copia(authed_mux, app, origen):
    r = _post(authed_mux, origen)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["rama"].startswith("copia/probar-el-borde-izquierdo-")
    assert _git(d["ruta"], "rev-parse", "HEAD") == _git(origen, "rev-parse", "HEAD")
    assert (__import__("pathlib").Path(d["ruta"]) / "o.txt").exists()
    entrada = app.state.tacciones.worktrees.get(d["ruta"])
    assert entrada["origen_rama"] == "feature/o" and entrada["origen_pane"] == PANE
    assert entrada["origen_session_id"] == "s-uno"
    assert entrada["origen_nombre"] == "Sesión Uno" and entrada["base"] == _git(origen, "rev-parse", "HEAD")


def test_el_mensaje_dice_de_donde_nace_y_que_lo_no_commiteado_no_viaja(authed_mux, app, origen):
    assert _post(authed_mux, origen).status_code == 200
    texto = app.state.mensajes.execute.await_args[0][0].texto
    assert "copia/probar-el-borde-izquierdo-" in texto and "Sesión Uno" in texto and "feature/o" in texto
    assert "no commiteó" in texto and "probar el borde izquierdo" in texto


def test_nota_ajena_va_con_prefijo_de_pedido(authed_mux, app, origen):
    from orquestador.dominio import PREFIJO_PEDIDO
    r = authed_mux.app.state.tacciones
    import asyncio
    from orquestador.terminales_acciones import Ctx, NuevaTareaBody
    body = NuevaTareaBody(id="copia0002", repo=str(origen), tarea="hacé x", base="mi_rama", base_pane=PANE)
    creado = asyncio.run(r.nueva_tarea(Ctx(ip="t", user="u", device="d"), body, permiso="default", nota_ajena=True))
    assert PREFIJO_PEDIDO + "hacé x" in creado["tarea"]


def test_con_ticket_y_mi_rama_400_no_crea(authed_mux, origen):
    r = _post(authed_mux, origen, ticket="ABC-123")
    assert r.status_code == 400 and not list(origen.parent.glob("proy-*"))


def test_mi_rama_sin_sesion_o_sesion_desconocida_400(authed_mux, origen):
    assert _post(authed_mux, origen, base_pane=None).status_code == 400
    assert _post(authed_mux, origen, base_pane="w9:p7").status_code == 400
    assert not list(origen.parent.glob("proy-*"))


def test_sesion_de_otro_repo_400_no_crea(authed_mux, app, origen, tmp_path):
    ajeno = tmp_path / "ajeno"
    ajeno.mkdir()
    _git(ajeno, "init", "-q", "-b", "main")
    (ajeno / "a").write_text("a")
    _git(ajeno, "add", ".")
    _git(ajeno, "commit", "-q", "-m", "x")
    app.state.tacciones.cwd_de_pane = lambda pane: (str(ajeno), "Ajena")
    r = _post(authed_mux, origen)
    assert r.status_code == 400 and not list(origen.parent.glob("proy-*"))


def test_base_invalida_400(authed_mux, origen):
    assert _post(authed_mux, origen, base="--upload-pack=x").status_code == 400
    assert _post(authed_mux, origen, base_pane="w9:p1; rm -rf").status_code == 400


def test_tope_de_tres_copias_por_repo(authed_mux, origen):
    for i in range(3):
        assert _post(authed_mux, origen, id=f"copia1{i:03d}", tarea=f"tarea {i}").status_code == 200
    r = _post(authed_mux, origen, id="copia1999", tarea="una más")
    assert r.status_code == 409 and "3" in r.json()["detail"]


def test_base_defecto_sigue_igual(authed_mux, origen):
    r = _post(authed_mux, origen, base="defecto", base_pane=None, id="copia2001", tarea="algo comun")
    assert r.status_code == 200 and r.json()["rama"] == "feature/algo-comun"


def test_limpieza_lista_copias_sin_sesion_abierta_y_borra_solo_las_borrables(authed_mux, app, origen):
    from pathlib import Path
    r = _post(authed_mux, origen)
    assert r.status_code == 200
    ruta = r.json()["ruta"]
    hub = app.state.hub
    hub.board = {"workspaces": []}
    lista = authed_mux.get("/api/limpieza/copias").json()["copias"]
    assert [c["ruta"] for c in lista] == [ruta] and lista[0]["borrable"] is True
    assert lista[0]["origen_rama"] == "feature/o"
    hub.board = {"workspaces": [{"tabs": [{"agents": [{"pane_id": "w2:p1", "cwd": ruta, "title": "x"}]}]}]}
    assert authed_mux.get("/api/limpieza/copias").json()["copias"] == []
    hub.board = {"workspaces": []}
    (Path(ruta) / "sucio.txt").write_text("x")
    lista = authed_mux.get("/api/limpieza/copias").json()["copias"]
    assert lista[0]["borrable"] is False and lista[0]["motivo"] == "Tiene cambios sin guardar"
    assert authed_mux.post("/api/terminales/nueva-tarea/borrar-copia", json={"ruta": ruta}).status_code == 409
    assert Path(ruta).exists()
