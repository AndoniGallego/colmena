"""Copia aparte (git y registro): rama copia/<slug>-<hex4>, HEAD de la sesión de origen, estado y borrado."""
import pytest

from orquestador.nueva_tarea import (MAX_COPIAS_POR_REPO, Worktrees, borrar_copia, cabeza_de, copias_vivas,
                                     crear_worktree, estado_copia, rama_copia, sufijo_dependencias, validar_rama)
from orquestador.dominio import TraspasoError

from test_nueva_tarea import _git, repo  # noqa: F401


def test_rama_copia_forma_y_valida():
    rama = rama_copia("Arreglar el botón ¡ya!")
    assert rama.startswith("copia/arreglar-el-boton-ya-") and validar_rama(rama) == rama
    assert len(rama.rsplit("-", 1)[1]) == 4 and int(rama.rsplit("-", 1)[1], 16) >= 0
    assert len(rama_copia("x" * 200)) <= 80


def test_rama_copia_con_texto_hostil_sigue_valida():
    assert validar_rama(rama_copia("--foo; rm -rf / $(x)\n"))


def test_cabeza_de_la_sesion_da_sha_y_rama(repo):
    _git(repo, "checkout", "-q", "-b", "feature/x")
    (repo / "b.txt").write_text("b")
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "dos")
    cab = cabeza_de(str(repo), str(repo))
    assert cab == {"head": _git(repo, "rev-parse", "HEAD"), "rama": "feature/x"}


def test_cabeza_de_acepta_otra_copia_del_mismo_repo(repo, tmp_path):
    otra = tmp_path / "proy-otra"
    _git(repo, "worktree", "add", "-q", "-b", "feature/otra", str(otra))
    assert cabeza_de(str(otra), str(repo))["rama"] == "feature/otra"


def test_cabeza_de_rechaza_otro_repo_y_detached(repo, tmp_path):
    ajeno = tmp_path / "ajeno"
    ajeno.mkdir()
    _git(ajeno, "init", "-q", "-b", "main")
    (ajeno / "a").write_text("a")
    _git(ajeno, "add", ".")
    _git(ajeno, "commit", "-q", "-m", "x")
    with pytest.raises(TraspasoError) as e:
        cabeza_de(str(ajeno), str(repo))
    assert e.value.status == 400
    _git(repo, "checkout", "-q", "--detach")
    with pytest.raises(TraspasoError) as e:
        cabeza_de(str(repo), str(repo))
    assert "rama" in e.value.detail


def _copia(repo, tmp_path, origen_rama="main", slug="aux"):
    head = _git(repo, "rev-parse", "HEAD")
    rama = rama_copia(slug)
    ruta = str(tmp_path / f"proy-{slug}")
    crear_worktree(str(repo), rama, ruta, head)
    return {"ruta": ruta, "repo": str(repo), "rama": rama, "base": head, "origen_rama": origen_rama,
            "origen_pane": "w1:p1", "origen_nombre": "Uno"}


def _commit_en_copia(e):
    from pathlib import Path
    (Path(e["ruta"]) / "n.txt").write_text("n")
    _git(e["ruta"], "add", ".")
    _git(e["ruta"], "commit", "-q", "-m", "trabajo")


def test_copia_sin_commits_es_borrable_y_borra_tambien_la_rama(repo, tmp_path):
    e = _copia(repo, tmp_path)
    assert estado_copia(e)["borrable"] is True
    borrar_copia(e)
    assert not (tmp_path / "proy-aux").exists()
    assert _git(repo, "branch", "--list", e["rama"]) == ""


def test_copia_con_commits_solo_es_borrable_si_esta_integrada_y_deja_la_rama(repo, tmp_path):
    e = _copia(repo, tmp_path)
    _commit_en_copia(e)
    assert estado_copia(e) == {"borrable": False, "motivo": "La rama no está mergeada"}
    _git(repo, "merge", "-q", "--ff-only", e["rama"])
    assert estado_copia(e)["borrable"] is True
    borrar_copia(e)
    assert _git(repo, "branch", "--list", e["rama"]) != ""


def test_copia_contenida_en_la_rama_de_origen_es_borrable_aunque_main_no_la_tenga(repo, tmp_path):
    _git(repo, "checkout", "-q", "-b", "feature/o")
    e = _copia(repo, tmp_path, origen_rama="feature/o")
    _commit_en_copia(e)
    _git(repo, "merge", "-q", "--ff-only", e["rama"])
    _git(repo, "checkout", "-q", "main")
    assert estado_copia(e)["borrable"] is True


def test_copia_con_cambios_sin_guardar_no_es_borrable(repo, tmp_path):
    e = _copia(repo, tmp_path)
    (tmp_path / "proy-aux" / "sucio.txt").write_text("x")
    assert estado_copia(e) == {"borrable": False, "motivo": "Tiene cambios sin guardar"}
    with pytest.raises(TraspasoError):
        borrar_copia(e)
    assert (tmp_path / "proy-aux").exists()


def test_registro_guarda_y_lee_los_campos_de_origen(tmp_path):
    w = Worktrees(tmp_path)
    w.agregar({"ruta": "/a/b", "repo": "/a", "rama": "copia/x-1abc", "base": "0" * 40, "origen_rama": "feature/o",
               "origen_pane": "w1:p1", "origen_nombre": "Uno", "basura": "x"})
    e = w.get("/a/b")
    assert e["origen_rama"] == "feature/o" and e["origen_pane"] == "w1:p1" and e["origen_nombre"] == "Uno"
    assert "basura" not in e


def test_copias_vivas_cuenta_solo_copia_del_mismo_repo(tmp_path):
    for n in ("a-0", "a-1", "a-f", "z-0"):
        (tmp_path / n).mkdir()
    w = Worktrees(tmp_path)
    for i in range(2):
        w.agregar({"ruta": str(tmp_path / f"a-{i}"), "repo": "/a", "rama": f"copia/x-000{i}", "base": "b"})
    w.agregar({"ruta": str(tmp_path / "a-f"), "repo": "/a", "rama": "feature/x", "base": "b"})
    w.agregar({"ruta": str(tmp_path / "z-0"), "repo": "/z", "rama": "copia/x-0009", "base": "b"})
    w.agregar({"ruta": str(tmp_path / "a-borrada"), "repo": "/a", "rama": "copia/x-0008", "base": "b"})
    assert copias_vivas(w, "/a") == 2 and MAX_COPIAS_POR_REPO == 3


def test_estado_de_una_copia_borrada_a_mano_es_olvidable(tmp_path):
    e = {"ruta": str(tmp_path / "ya-no-esta"), "repo": "/a", "rama": "copia/x-0001", "base": "b"}
    assert estado_copia(e) == {"borrable": False, "olvidable": True, "motivo": "La copia ya no está"}


def test_sufijo_dependencias_tiene_tope(tmp_path, monkeypatch):
    for k, v in (("GIT_AUTHOR_NAME", "t"), ("GIT_AUTHOR_EMAIL", "t@t"), ("GIT_COMMITTER_NAME", "t"),
                 ("GIT_COMMITTER_EMAIL", "t@t")):
        monkeypatch.setenv(k, v)
    from orquestador.nueva_tarea import SUFIJO_MAX
    r = tmp_path / "r"
    r.mkdir()
    _git(r, "init", "-q", "-b", "main")
    for d in ("a" * 60, "b" * 60, "c" * 60):
        (r / d / d).mkdir(parents=True)
        for lock in ("uv.lock", "package-lock.json", "pnpm-lock.yaml"):
            (r / d / d / lock).write_text("")
    _git(r, "add", ".")
    _git(r, "commit", "-q", "-m", "x")
    s = sufijo_dependencias(str(r), "main")
    assert s and len(s) <= SUFIJO_MAX


def test_sufijo_dependencias_segun_lockfiles_de_la_base(repo):
    assert sufijo_dependencias(str(repo), "main") == ""
    (repo / "uv.lock").write_text("")
    (repo / "package-lock.json").write_text("{}")
    _git(repo, "add", ".")
    _git(repo, "commit", "-q", "-m", "locks")
    s = sufijo_dependencias(str(repo), "main")
    assert "no están instaladas" in s and "uv sync" in s and "npm ci" in s and "pnpm" not in s
