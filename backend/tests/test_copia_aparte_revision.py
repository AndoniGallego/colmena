"""Arreglos de la revisión de la copia aparte: tope sin copias borradas, olvidar, setup, commit guardado."""
import os
import shutil
from pathlib import Path

from test_copia_aparte_api import PANE, _post, origen  # noqa: F401
from test_nueva_tarea import _git, repo  # noqa: F401
from test_nueva_tarea_ticket import _confiar, _con_setup, authed_mux, mux_enchufe  # noqa: F401


def test_copias_borradas_a_mano_no_cuentan_para_el_tope(authed_mux, app, origen):
    rutas = [_post(authed_mux, origen, id=f"copia3{i:03d}", tarea=f"tarea {i}").json()["ruta"] for i in range(3)]
    assert _post(authed_mux, origen, id="copia3999", tarea="una más").status_code == 409
    shutil.rmtree(rutas[0])
    assert _post(authed_mux, origen, id="copia3998", tarea="ahora sí").status_code == 200


def test_copia_borrada_a_mano_se_puede_olvidar_desde_limpieza(authed_mux, app, origen):
    d = _post(authed_mux, origen).json()
    ruta, rama = d["ruta"], d["rama"]
    (Path(ruta) / "n.txt").write_text("n")
    _git(ruta, "add", ".")
    _git(ruta, "commit", "-q", "-m", "trabajo propio")
    shutil.rmtree(ruta)
    app.state.hub.board = {"workspaces": []}
    (c,) = authed_mux.get("/api/limpieza/copias").json()["copias"]
    assert c["borrable"] is False and c["olvidable"] is True and c["motivo"] == "La copia ya no está"
    assert authed_mux.post("/api/terminales/nueva-tarea/borrar-copia", json={"ruta": ruta}).status_code == 200
    assert app.state.tacciones.worktrees.todas() == []
    assert authed_mux.get("/api/limpieza/copias").json()["copias"] == []
    assert _git(origen, "branch", "--list", rama) != ""


def test_copia_sin_ticket_aplica_el_setup_del_repo(authed_mux, app, origen, mux_enchufe):
    _git(origen, "checkout", "-q", "main")
    _con_setup(origen)
    _git(origen, "checkout", "-q", "feature/o")
    _git(origen, "merge", "-q", "main")
    r = _post(authed_mux, origen, id="copia4001")
    assert r.status_code == 409 and r.json()["codigo"] == "requiere_confianza"
    assert app.state.tacciones.worktrees.todas() == []
    assert _confiar(authed_mux, origen, r.json()["confianza"]).json() == {"ok": True}
    r = _post(authed_mux, origen, id="copia4001")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["preparar"]["puerto"] == 41000 and d["preparar"]["copiados"] == [".env"]
    assert open(os.path.join(d["ruta"], ".env")).read().startswith("TOKEN=")
    e = app.state.tacciones.worktrees.get(d["ruta"])
    assert e["puerto"] == 41000 and e["origen_rama"] == "feature/o" and e["origen_session_id"] == "s-uno"
    texto = app.state.mensajes.execute.await_args[0][0].texto
    assert "copia aparte" in texto and "COLMENA_PORT=41000" in texto and "no están instaladas" not in texto


def test_aprobar_parte_del_commit_que_mostro_la_tarjeta(authed_mux, app, origen):
    head0 = _git(origen, "rev-parse", "HEAD")
    item, _ = app.state.pedidos_sesion.tarea_libre(
        {"accion": "tarea", "carpeta": str(origen), "mensaje": "probar", "base": "mi_rama"}, PANE, "s-uno", "Uno")
    assert item["tarea"]["head"] == head0
    (Path(origen) / "mas.txt").write_text("mas")
    _git(origen, "add", ".")
    _git(origen, "commit", "-q", "-m", "después de pedir")
    _git(origen, "checkout", "-q", "-b", "feature/p")
    r = authed_mux.post(f"/api/pedidos-pestana/{item['id']}/abrir")
    assert r.status_code == 200, r.text
    (e,) = app.state.tacciones.worktrees.todas()
    assert e["base"] == head0 and e["origen_rama"] == "feature/o"
    assert _git(e["ruta"], "rev-parse", "HEAD") == head0 and not (Path(e["ruta"]) / "mas.txt").exists()


def _origen_con_setup_propio(origen):
    _git(origen, "checkout", "-q", "main")
    _con_setup(origen)
    _git(origen, "checkout", "-q", "feature/o")
    _git(origen, "merge", "-q", "main")
    (origen / ".colmena" / "setup.toml").write_text('copiar = [".env"]\nscript = "scripts/setup.sh"\npuertos = 5\n')
    _git(origen, "add", "-A")
    _git(origen, "commit", "-q", "-m", "setup propio de la rama")


def _confiar_en(c, origen, payload, **extra):
    return c.post("/api/terminales/nueva-tarea/confiar", json={
        "repo": str(origen), "setup_sha256": payload["setup_sha256"], "script_sha256": payload["script_sha256"],
        **extra})


def test_confiar_lee_el_setup_de_la_base_que_mostro_la_tarjeta(authed_mux, app, origen, mux_enchufe):
    _origen_con_setup_propio(origen)
    r = _post(authed_mux, origen, id="copia5001")
    assert r.status_code == 409 and r.json()["codigo"] == "requiere_confianza", r.text
    conf = r.json()["confianza"]
    assert "puertos = 5" in conf["setup_toml"]
    assert _confiar_en(authed_mux, origen, conf, base=conf["base"]).json() == {"ok": True}
    r = _post(authed_mux, origen, id="copia5001")
    assert r.status_code == 200, r.text
    assert r.json()["preparar"]["puerto"] == 41000


def test_confiar_rechaza_una_base_que_no_existe(authed_mux, app, origen, mux_enchufe):
    _origen_con_setup_propio(origen)
    conf = _post(authed_mux, origen, id="copia5002").json()["confianza"]
    assert _confiar_en(authed_mux, origen, conf, base="0" * 40).status_code == 409
    assert _confiar_en(authed_mux, origen, conf, base="--upload-pack=x").status_code == 400


def test_confiar_con_otra_base_no_guarda_la_confianza_del_setup_mostrado(authed_mux, app, origen, mux_enchufe):
    _origen_con_setup_propio(origen)
    conf = _post(authed_mux, origen, id="copia5003").json()["confianza"]
    r = _confiar_en(authed_mux, origen, conf, base=_git(origen, "rev-parse", "main"))
    assert r.status_code == 409 and r.json()["codigo"] == "requiere_confianza"
    assert _post(authed_mux, origen, id="copia5003").status_code == 409
