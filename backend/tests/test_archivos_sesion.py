"""@archivo en la caja del chat: archivos de la carpeta de la sesión, sin salir de ella ni mostrar secretos."""
import asyncio
import os
import subprocess

import pytest

from conftest import make_snapshot
from orquestador import archivos_sesion as arch
from terminales_support import aplicar_snapshot

PANE = "w1:p1"


def _arbol(root):
    for rel in ("src/app.py", "src/componentes/Boton.vue", "README.md", "docs/guia.md", ".env", ".env.local",
                "config/credentials.json", "certs/server.pem", "notas/secret-plan.md", "node_modules/x/index.js"):
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")


def _git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_NOSYSTEM="1", HOME=str(root))
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, env=env)


def listar(root, q="", **kw):
    return asyncio.run(arch.listar(str(root), q, **kw))


def test_sin_git_lista_los_archivos_relativos_sin_secretos(tmp_path):
    _arbol(tmp_path)
    rutas = listar(tmp_path, limite=100)["archivos"]
    assert "src/app.py" in rutas and "README.md" in rutas and "src/componentes/Boton.vue" in rutas
    for malo in (".env", ".env.local", "config/credentials.json", "certs/server.pem", "notas/secret-plan.md",
                 "node_modules/x/index.js"):
        assert malo not in rutas


def test_con_git_respeta_gitignore_e_incluye_no_rastreados(tmp_path):
    _arbol(tmp_path)
    (tmp_path / ".gitignore").write_text("docs/\nnode_modules/\n")
    _git(tmp_path, "init", "-q")
    _git(tmp_path, "add", "src/app.py")
    rutas = listar(tmp_path, limite=100)["archivos"]
    assert "src/app.py" in rutas and "README.md" in rutas
    assert "docs/guia.md" not in rutas and ".env" not in rutas


def test_busqueda_difusa_pone_primero_el_nombre(tmp_path):
    _arbol(tmp_path)
    rutas = listar(tmp_path, "boton")["archivos"]
    assert rutas[0] == "src/componentes/Boton.vue"
    assert listar(tmp_path, "scapp")["archivos"] == ["src/app.py"]
    assert listar(tmp_path, "zzz")["archivos"] == []


def test_tope_de_resultados(tmp_path):
    for i in range(40):
        (tmp_path / f"a{i:02d}.txt").write_text("x")
    out = listar(tmp_path, "a", limite=10)
    assert len(out["archivos"]) == 10


def test_symlink_que_sale_de_la_carpeta_no_aparece(tmp_path):
    adentro = tmp_path / "proy"
    adentro.mkdir()
    (adentro / "bien.txt").write_text("x")
    afuera = tmp_path / "afuera.txt"
    afuera.write_text("x")
    os.symlink(afuera, adentro / "link.txt")
    os.symlink(tmp_path, adentro / "dirlink")
    rutas = listar(adentro, limite=100)["archivos"]
    assert rutas == ["bien.txt"]


def test_symlink_que_sale_no_aparece_aunque_git_lo_rastree(tmp_path):
    adentro = tmp_path / "proy"
    adentro.mkdir()
    (adentro / "bien.txt").write_text("x")
    (tmp_path / "afuera.txt").write_text("x")
    os.symlink(tmp_path / "afuera.txt", adentro / "link.txt")
    _git(adentro, "init", "-q")
    _git(adentro, "add", "-A")
    assert listar(adentro, limite=100)["archivos"] == ["bien.txt"]


def test_carpeta_inexistente_o_relativa_es_404(tmp_path):
    with pytest.raises(arch.TraspasoError) as e:
        listar(tmp_path / "no-esta")
    assert e.value.status == 404
    with pytest.raises(arch.TraspasoError):
        listar("relativa")


@pytest.mark.parametrize("q", ["a\x00b", "x" * 201])
def test_busqueda_invalida_es_400(tmp_path, q):
    with pytest.raises(arch.TraspasoError) as e:
        listar(tmp_path, q)
    assert e.value.status == 400


# ---------- ruta ----------

def _con_cwd(enchufe, cwd):
    snap = make_snapshot()
    snap["agents"][0]["cwd"] = str(cwd)
    aplicar_snapshot(enchufe, snap)


def test_ruta_lista_la_carpeta_de_la_sesion(authed, enchufe, tmp_path):
    proy = tmp_path / "proy"
    proy.mkdir()
    _arbol(proy)
    _con_cwd(enchufe, proy)
    r = authed.get("/api/sesiones/archivos", params={"pane_id": PANE, "q": "app"})
    assert r.status_code == 200, r.text
    assert r.json()["archivos"][0] == "src/app.py"
    assert r.headers["cache-control"] == "no-store"


def test_ruta_pane_desconocido_es_404(authed, enchufe, tmp_path):
    _con_cwd(enchufe, tmp_path)
    assert authed.get("/api/sesiones/archivos", params={"pane_id": "w9:p9"}).status_code == 404


def test_ruta_pane_protegido_es_400(authed, enchufe, tmp_path):
    _con_cwd(enchufe, tmp_path)
    authed.app.state.archivos_sesion.protected_panes = lambda: {PANE}
    r = authed.get("/api/sesiones/archivos", params={"pane_id": PANE})
    assert r.status_code == 400


def test_ruta_exige_login(client):
    assert client.get("/api/sesiones/archivos", params={"pane_id": PANE}).status_code == 401


def test_variantes_de_secretos_no_aparecen(tmp_path):
    for rel in ("src/app.py", ".env-backup", ".env_old", ".env~", "infra/terraform.tfstate", "infra/terraform.tfstate.backup",
                "auth.json", ".bash_history", "notas/.zsh_history"):
        path = tmp_path / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x")
    rutas = listar(tmp_path, limite=100)["archivos"]
    assert rutas == ["src/app.py"]


def test_symlink_interno_a_un_secreto_no_aparece(tmp_path):
    (tmp_path / ".env").write_text("x")
    (tmp_path / "leeme.txt").write_text("x")
    (tmp_path / "config.txt").symlink_to(tmp_path / ".env")
    assert listar(tmp_path, limite=100)["archivos"] == ["leeme.txt"]


def test_nombres_con_caracteres_invisibles_o_bidi_no_aparecen(tmp_path):
    (tmp_path / "leeme.txt").write_text("x")
    (tmp_path / "‮txt.exe").write_text("x")
    (tmp_path / "a​b.txt").write_text("x")
    assert listar(tmp_path, limite=100)["archivos"] == ["leeme.txt"]
