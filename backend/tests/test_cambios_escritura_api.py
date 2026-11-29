"""Rutas de Commitear: índice, preparar/sacar, mensaje (borrador y propuesta de la sesión) y commit."""
import asyncio
import json
import subprocess

import pytest

from conftest import SID
from test_comentarios_diff import _cliente, _git, _login


def _salida(cwd, *args):
    env = {"HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "repos" / "r"
    r.mkdir(parents=True)
    _git(r, "init", "-q", "-b", "main")
    _git(r, "config", "user.email", "ando@test")
    _git(r, "config", "user.name", "Ando")
    (r / "a.txt").write_text("".join(f"l{i}\n" for i in range(30)))
    _git(r, "add", "-A")
    _git(r, "commit", "-qm", "base")
    _git(r, "checkout", "-qb", "feature/x")
    (r / "a.txt").write_text("".join(("CAMBIO\n" if i in (2, 25) else f"l{i}\n") for i in range(30)))
    (r / "n.txt").write_text("nuevo\n")
    return r


URL = f"/api/sesiones/{SID}/cambios"


@pytest.fixture
def c(tmp_path, projects, repo):
    return _login(_cliente(tmp_path, projects, repo, [repo.parent]))


def test_indice_y_preparar_un_hunk(c, repo):
    e = c.get(f"{URL}/indice").json()
    assert [a["path"] for a in e["unstaged"]] == ["a.txt"] and [a["path"] for a in e["nuevos"]] == ["n.txt"]
    a = c.get(f"{URL}/indice/archivo", params={"path": "a.txt", "lado": "unstaged"}).json()
    assert len(a["hunks"]) == 2
    r = c.post(f"{URL}/stage", json={"firma": e["firma"], "items": [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]}]})
    assert r.status_code == 200, r.text
    preparado = _salida(repo, "diff", "--cached")
    assert preparado.count("+CAMBIO") == 1


def test_firma_vieja_409(c, repo):
    e = c.get(f"{URL}/indice").json()
    (repo / "a.txt").write_text("otro\n")
    r = c.post(f"{URL}/stage", json={"firma": e["firma"], "items": [{"path": "a.txt"}]})
    assert r.status_code == 409 and "siguió trabajando" in r.json()["detail"]


def test_cuerpos_invalidos_422(c):
    e = c.get(f"{URL}/indice").json()
    for items in ([], [{"path": ""}], [{"path": "a.txt", "hunks": ["../x"]}]):
        assert c.post(f"{URL}/stage", json={"firma": e["firma"], "items": items}).status_code == 422
    assert c.get(f"{URL}/indice/archivo", params={"path": "a.txt", "lado": "otro"}).status_code == 422


def test_unstage_y_commit_con_auditoria(c, repo, tmp_path):
    e = c.get(f"{URL}/indice").json()
    assert c.post(f"{URL}/stage", json={"firma": e["firma"], "items": [{"path": "a.txt"}, {"path": "n.txt"}]}
                  ).status_code == 200
    e = c.get(f"{URL}/indice").json()
    assert c.post(f"{URL}/unstage", json={"firma": e["firma"], "items": [{"path": "n.txt"}]}).status_code == 200
    e = c.get(f"{URL}/indice").json()
    r = c.post(f"{URL}/commit", json={"firma": e["firma"], "mensaje": "feat: cambia a"})
    assert r.status_code == 200, r.text
    assert r.json()["titulo"] == "feat: cambia a"
    assert _salida(repo, "log", "-1", "--format=%s").strip() == "feat: cambia a"
    lineas = (tmp_path / "git-escritura.log").read_text().splitlines()
    acciones = [json.loads(x)["accion"] for x in lineas]
    assert acciones == ["preparar", "sacar", "commit"]
    assert json.loads(lineas[-1])["sesion"] == SID


def test_commit_en_main_pide_confirmar(c, repo):
    _git(repo, "checkout", "-q", "main")
    _git(repo, "add", "n.txt")
    e = c.get(f"{URL}/indice").json()
    assert e["protegida"] is True
    r = c.post(f"{URL}/commit", json={"firma": e["firma"], "mensaje": "feat: x"})
    assert r.status_code == 409 and "main" in r.json()["detail"]
    r = c.post(f"{URL}/commit", json={"firma": e["firma"], "mensaje": "feat: x", "confirmo_rama": "main"})
    assert r.status_code == 200


def test_mensaje_borrador_y_propuesta_de_la_sesion(c, repo):
    _git(repo, "add", "n.txt")
    m = c.get(f"{URL}/mensaje").json()
    assert m["borrador"].startswith("feat: actualiza n.txt") and m["propuesta"] is None
    ops = c.state.mcp_ops
    res = asyncio.run(ops["proponer_commit"]({"sesion_id": "w1:p1", "pane_id": "w1:p1", "claude_session_id": SID},
                                             {"mensaje": "feat(n): agrega n"}))
    assert res["ok"] is True
    assert c.get(f"{URL}/mensaje").json()["propuesta"] == "feat(n): agrega n"


def test_pedir_mensaje_a_la_sesion(c, repo):
    _git(repo, "add", "n.txt")
    r = c.post(f"{URL}/mensaje/pedir", json={"id": "pc-12345678"})
    assert r.status_code == 200, r.text
    enviados = c.enchufe.calls_of("mandar_prompt")
    assert len(enviados) == 1 and "colmena_proponer_commit" in enviados[0][2] and "n.txt" in enviados[0][2]


def test_pedir_sin_nada_preparado_400(c):
    assert c.post(f"{URL}/mensaje/pedir", json={"id": "pc-12345678"}).status_code == 400
    assert c.enchufe.calls_of("mandar_prompt") == []


def test_herramienta_mcp_proponer_commit():
    from orquestador.commit_mensaje import PropuestasCommit
    from orquestador.mcp_canal import ErrorCanal
    from orquestador.mcp_colmena import HERRAMIENTAS, ServidorStdio
    from orquestador.mcp_ops import OpsCommit
    h = next(x for x in HERRAMIENTAS if x[0] == "colmena_proponer_commit")
    d = ServidorStdio._definicion(h)
    assert d["annotations"] == {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": False}
    assert "execution" not in d
    ops = OpsCommit(PropuestasCommit())
    yo = {"sesion_id": "w1:p1", "pane_id": "w1:p1", "claude_session_id": None}
    for args in ({}, {"mensaje": ""}, {"mensaje": "x" * 2001}, {"mensaje": 3}):
        with pytest.raises(ErrorCanal):
            asyncio.run(ops.proponer_commit(yo, args))
    asyncio.run(ops.proponer_commit(yo, {"mensaje": "fix: algo"}))
    assert ops.propuestas.leer("w1:p1") == "fix: algo"


def test_commit_borra_la_propuesta_de_la_sesion(c, repo):
    _git(repo, "add", "n.txt")
    asyncio.run(c.state.mcp_ops["proponer_commit"](
        {"sesion_id": "w1:p1", "pane_id": "w1:p1", "claude_session_id": SID}, {"mensaje": "feat(n): agrega n"}))
    e = c.get(f"{URL}/indice").json()
    assert c.post(f"{URL}/commit", json={"firma": e["firma"], "mensaje": "feat(n): agrega n"}).status_code == 200
    assert c.get(f"{URL}/mensaje").json()["propuesta"] is None


def test_repo_que_empieza_mas_arriba_de_lo_permitido(tmp_path, projects, repo):
    sub = repo / "sub"
    sub.mkdir()
    c = _login(_cliente(tmp_path, projects, sub, [sub]))
    e = c.get(f"{URL}/indice").json()
    assert e["repo"] is False
    assert c.post(f"{URL}/stage", json={"firma": "abc", "items": [{"path": "n.txt"}]}).status_code == 400
    assert _salida(repo, "diff", "--cached", "--name-only") == ""


def test_descartar_listar_y_restaurar_con_auditoria(c, repo, tmp_path):
    antes = (repo / "a.txt").read_bytes()
    e = c.get(f"{URL}/indice").json()
    r = c.post(f"{URL}/descartar", json={"firma": e["firma"], "items": [{"path": "a.txt"}, {"path": "n.txt"}]})
    assert r.status_code == 200, r.text
    pid = r.json()["papelera_id"]
    assert not (repo / "n.txt").exists() and b"CAMBIO" not in (repo / "a.txt").read_bytes()
    lista = c.get(f"{URL}/papelera").json()["entradas"]
    assert [x["id"] for x in lista] == [pid] and sorted(lista[0]["rutas"]) == ["a.txt", "n.txt"]
    assert c.post(f"{URL}/papelera/{pid}/restaurar").status_code == 200
    assert (repo / "a.txt").read_bytes() == antes and (repo / "n.txt").read_text() == "nuevo\n"
    assert c.get(f"{URL}/papelera").json()["entradas"] == []
    acciones = [json.loads(x)["accion"] for x in (tmp_path / "git-escritura.log").read_text().splitlines()]
    assert acciones == ["descartar", "restaurar"]
    assert list((tmp_path / "papelera").iterdir())


def test_descartar_con_firma_vieja_409(c, repo):
    e = c.get(f"{URL}/indice").json()
    (repo / "a.txt").write_text("otro\n")
    r = c.post(f"{URL}/descartar", json={"firma": e["firma"], "items": [{"path": "n.txt"}]})
    assert r.status_code == 409 and (repo / "n.txt").exists()


@pytest.mark.parametrize("pid", ["a..b", "...", "1700000000-zz", "x" * 80, "1700000000-abcdef012345.json"])
def test_restaurar_id_malicioso_400(c, pid):
    assert c.post(f"{URL}/papelera/{pid}/restaurar").status_code == 400


def test_carpeta_no_permitida_403(tmp_path, projects, repo):
    c = _login(_cliente(tmp_path, projects, repo, [tmp_path / "otra"]))
    assert c.get(f"{URL}/indice").status_code == 403
    assert c.post(f"{URL}/stage", json={"firma": "abc", "items": [{"path": "a.txt"}]}).status_code == 403
