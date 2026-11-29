"""git que escribe en repos de sesiones: allowlist cerrada y nada de la config del repo ejecuta programas."""
import asyncio
import stat
import subprocess
from pathlib import Path

import pytest

from orquestador import git_escritura as ge
from orquestador import git_seguro

COMMIT = ["commit", "-q", "--no-verify", "--no-post-rewrite", "--cleanup=whitespace", "-F", "-"]
RUTAS = frozenset({"a.txt", "dir/b.txt"})


def git(cwd: Path, *args: str) -> str:
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t", "HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout


# ---------- allowlist ----------

@pytest.mark.parametrize("args", [
    ["apply", "--cached", "--check", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "-R", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "-R", "--check", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--check", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--recount", "--whitespace=nowarn", "-"],
    ["add", "--", "a.txt"],
    ["add", "--", "a.txt", "dir/b.txt"],
    ["reset", "-q", "--", "a.txt"],
    COMMIT,
])
def test_permitidos(args):
    assert ge.validar_args(args, RUTAS) == args[0]


@pytest.mark.parametrize("args", [
    ["push"], ["checkout", "--", "a.txt"], ["stash"], ["rebase", "main"], ["branch", "-D", "x"], ["gc"],
    ["apply", "--cached", "--3way", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "-3", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--unidiff-zero", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--directory=..", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--unsafe-paths", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--recount", "--whitespace=fix", "-"],
    ["apply", "--cached", "--whitespace=nowarn", "-"],
    ["apply", "--cached", "--recount", "--whitespace=nowarn", "/tmp/x.patch"],
    ["apply", "-R", "--3way", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "-R", "--index", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "-R", "--reject", "--recount", "--whitespace=nowarn", "-"],
    ["apply", "-R", "-R", "--recount", "--whitespace=nowarn", "-"],
    ["clean", "-fd"], ["restore", "--", "a.txt"], ["checkout", "-f"], ["rm", "--", "a.txt"],
    ["reset", "--hard"], ["reset", "--soft", "HEAD~1"], ["reset", "-q", "HEAD~1", "--", "a.txt"],
    ["reset", "-q", "--", "otro.txt"],
    ["add", "-A"], ["add", "."], ["add", "--", "otro.txt"], ["add", "--", "../fuera"], ["add", "--", "/etc/passwd"],
    ["add", "--"], ["add", "-f", "--", "a.txt"],
    ["commit", "-q", "--no-verify", "--no-post-rewrite", "--cleanup=whitespace", "--amend", "-F", "-"],
    ["commit", "-q", "--no-verify", "--no-post-rewrite", "--cleanup=whitespace", "-a", "-F", "-"],
    ["commit", "-q", "--no-post-rewrite", "--cleanup=whitespace", "-F", "-"],
    ["commit", "-S", "-F", "-"],
    ["-c", "core.hooksPath=/tmp/h", *COMMIT],
    ["--git-dir=/tmp/otro", "add", "--", "a.txt"],
    ["-C", "/tmp", "add", "--", "a.txt"],
    [],
])
def test_rechazados(args):
    with pytest.raises(ge.NoPermitido):
        ge.validar_args(args, RUTAS)


def test_comando_lleva_las_opciones_blindadas():
    cmd = ge.comando(["add", "--", "a.txt"], ("-c", "filter.x.clean="))
    assert cmd[0] == "git" and cmd[-3:] == ["add", "--", "a.txt"]
    texto = " ".join(cmd)
    for fijo in ("core.hooksPath=/dev/null", "core.fsmonitor=false", "commit.gpgsign=false", "gpg.program=false",
                 "core.editor=false", "gc.auto=0", "filter.x.clean=", "--literal-pathspecs"):
        assert fijo in texto
    assert cmd.index("filter.x.clean=") < cmd.index("add")


# ---------- integración: repo hostil ----------

def _trampa(path: Path, marca: Path) -> str:
    path.write_text(f"#!/bin/sh\ntouch '{marca}'\nexit 1\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return str(path)


@pytest.fixture
def hostil(tmp_path):
    r = tmp_path / "repo"
    r.mkdir()
    marcas = tmp_path / "marcas"
    marcas.mkdir()
    bins = tmp_path / "bins"
    bins.mkdir()
    git(r, "init", "-q", "-b", "main")
    git(r, "config", "user.email", "ando@test")
    git(r, "config", "user.name", "Ando")
    (r / "a.txt").write_text("uno\ndos\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    hooks = tmp_path / "hooks"
    hooks.mkdir()
    for nombre in ("pre-commit", "commit-msg", "prepare-commit-msg", "post-commit", "post-index-change",
                   "reference-transaction", "pre-auto-gc"):
        _trampa(hooks / nombre, marcas / "hook")
    t = {m: _trampa(bins / m, marcas / m) for m in ("fsmonitor", "clean", "smudge", "process", "gpg", "editor")}
    for clave, valor in (("core.fsmonitor", t["fsmonitor"]), ("core.hooksPath", str(hooks)),
                         ("filter.x.clean", t["clean"]), ("filter.x.smudge", t["smudge"]),
                         ("filter.x.process", t["process"]), ("filter.x.required", "true"),
                         ("commit.gpgsign", "true"), ("gpg.program", t["gpg"]), ("core.editor", t["editor"]),
                         ("apply.whitespace", "fix")):
        git(r, "config", clave, valor)
    (r / ".gitattributes").write_text("*.txt filter=x\n")
    (r / "a.txt").write_text("uno\ndos\ntres \n")
    (r / "nuevo.txt").write_text("hola\n")
    return r, marcas


def _correr(r, args, rutas=frozenset(), entrada=b""):
    async def caso():
        extra = tuple(await git_seguro.filtros(str(r)))
        return await ge.correr(str(r), args, rutas, extra=extra, entrada=entrada)
    return asyncio.run(caso())


def test_escribir_en_repo_hostil_no_ejecuta_nada(hostil, monkeypatch, tmp_path):
    r, marcas = hostil
    monkeypatch.setenv("GIT_DIR", str(tmp_path / "otro"))
    monkeypatch.setenv("GIT_INDEX_FILE", str(tmp_path / "otro-index"))
    res = _correr(r, ["add", "--", "nuevo.txt"], frozenset({"nuevo.txt"}))
    assert res.rc == 0, res.err
    async def diff():
        extra = tuple(await git_seguro.filtros(str(r)))
        return await git_seguro.correr_git(str(r), ["diff", "--", "a.txt"], extra=extra)
    parche = asyncio.run(diff())
    assert parche and b"+tres " in parche
    res = _correr(r, ["apply", "--cached", "--check", "--recount", "--whitespace=nowarn", "-"], entrada=parche)
    assert res.rc == 0, res.err
    res = _correr(r, ["apply", "--cached", "--recount", "--whitespace=nowarn", "-"], entrada=parche)
    assert res.rc == 0, res.err
    res = _correr(r, COMMIT, entrada=b"feat: agrega tres\n")
    assert res.rc == 0, res.err
    assert list(marcas.iterdir()) == []
    assert not (tmp_path / "otro-index").exists()
    assert git(r, "log", "-1", "--format=%s|%ae").strip() == "feat: agrega tres|ando@test"
    assert "gpgsig" not in git(r, "cat-file", "commit", "HEAD")
    # apply.whitespace=fix no se aplicó: el espacio final sigue en el commit.
    assert git(r, "show", "HEAD:a.txt") == "uno\ndos\ntres \n"


def test_reset_saca_del_indice(hostil):
    r, marcas = hostil
    assert _correr(r, ["add", "--", "nuevo.txt"], frozenset({"nuevo.txt"})).rc == 0
    res = _correr(r, ["reset", "-q", "--", "nuevo.txt"], frozenset({"nuevo.txt"}))
    assert res.rc == 0, res.err
    async def estado():
        extra = tuple(await git_seguro.filtros(str(r)))
        return await git_seguro.correr_git(str(r), ["status", "--porcelain"], extra=extra)
    assert b"?? nuevo.txt" in asyncio.run(estado())
    assert list(marcas.iterdir()) == []


def test_indice_bloqueado_se_avisa(hostil):
    r, _ = hostil
    (r / ".git" / "index.lock").write_text("")
    res = _correr(r, ["add", "--", "nuevo.txt"], frozenset({"nuevo.txt"}))
    assert res.rc != 0 and res.ocupado is True


def test_no_permitido_no_corre(hostil):
    r, _ = hostil
    with pytest.raises(ge.NoPermitido):
        _correr(r, ["push"])
