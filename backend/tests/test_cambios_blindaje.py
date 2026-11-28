"""Un repo hostil no tiene que ejecutar nada cuando Colmena mira sus cambios."""
import asyncio
import os
import stat
import subprocess
from pathlib import Path

import pytest

from orquestador.cambios import CambiosService

RARA = "Este repo usa una configuración de git que Colmena no lee por seguridad"


def git(cwd: Path, *args: str) -> str:
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t", "HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout


def _script(path: Path, marca: Path) -> str:
    path.write_text(f"#!/bin/sh\ntouch '{marca}'\ncat\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)
    return str(path)


MARCAS = ("fsmonitor", "hook", "textconv", "clean", "smudge", "process", "external", "command")


@pytest.fixture
def hostil(tmp_path):
    r = tmp_path / "repo"
    r.mkdir()
    marcas = tmp_path / "marcas"
    marcas.mkdir()
    bins = tmp_path / "bins"
    bins.mkdir()
    git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("uno\ndos\n")
    (r / "b.md").write_text("viejo\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    git(r, "checkout", "-qb", "feature/x")
    (r / "a.txt").write_text("uno\ndos\ntres\n")
    git(r, "commit", "-qam", "feat: tres")
    hooks = tmp_path / "hooks"
    hooks.mkdir()
    for nombre in ("post-index-change", "post-checkout", "pre-commit", "reference-transaction"):
        _script(hooks / nombre, marcas / "hook")
    s = {m: _script(bins / m, marcas / m) for m in MARCAS}
    for clave, valor in (("core.fsmonitor", s["fsmonitor"]), ("core.hooksPath", str(hooks)),
                         ("diff.x.textconv", s["textconv"]), ("diff.x.command", s["command"]),
                         ("diff.external", s["external"]), ("filter.x.clean", s["clean"]),
                         ("filter.x.smudge", s["smudge"]), ("filter.y.process", s["process"]),
                         ("filter.x.required", "true")):
        git(r, "config", clave, valor)
    (r / ".gitattributes").write_text("*.txt filter=x diff=x\n*.md filter=y\n")
    (r / "a.txt").write_text("uno\ndos\ntres\ncuatro\n")
    (r / "b.md").write_text("nuevo\n")
    (r / "nuevo.txt").write_text("hola\n")
    return r, marcas


def _corridas(marcas: Path) -> list:
    return sorted(p.name for p in marcas.iterdir())


def test_el_repo_hostil_si_ejecuta_sin_blindaje(hostil):
    """Control: el armado de verdad dispara las marcas con un git común."""
    r, marcas = hostil
    git(r, "status", "--porcelain")
    git(r, "diff", "main", "--", "a.txt")
    git(r, "diff", "main", "--", "b.md")
    assert {"fsmonitor", "hook", "clean", "command", "process"} <= set(_corridas(marcas))


def test_mirar_los_cambios_no_ejecuta_nada_del_repo(hostil):
    r, marcas = hostil
    for p in marcas.iterdir():
        p.unlink()

    async def cuerpo():
        svc = CambiosService()
        out = await svc.cambios(str(r), refrescar=True)
        assert out["repo"] is True
        assert {"a.txt", "b.md", "nuevo.txt"} <= {a["path"] for a in out["archivos"]}
        assert "+cuatro" in (await svc.archivo(str(r), "a.txt"))["diff"]
        assert "+nuevo" in (await svc.archivo(str(r), "b.md"))["diff"]
        sha = out["commits"][0]["sha"]
        for alcance in ("sin_commitear", f"commit:{sha}"):
            await svc.cambios(str(r), alcance=alcance)
            await svc.archivo(str(r), "a.txt", alcance=alcance)
        await svc.firma(str(r))
    asyncio.run(cuerpo())
    assert _corridas(marcas) == []


def test_nombre_de_filtro_raro_no_lee_el_repo(hostil):
    r, marcas = hostil
    git(r, "config", "filter.a b.clean", "x")
    for p in marcas.iterdir():
        p.unlink()

    async def cuerpo():
        out = await CambiosService().cambios(str(r), refrescar=True)
        assert out["repo"] is False
        assert out.get("aviso") == RARA
    asyncio.run(cuerpo())
    assert _corridas(marcas) == []


def test_solo_subcomandos_de_lectura(hostil, monkeypatch):
    from orquestador import git_seguro
    r, _ = hostil
    vistos = []
    real = git_seguro._exec

    async def espia(cmd, cwd, timeout):
        vistos.append(cmd[1:])
        return await real(cmd, cwd, timeout)

    monkeypatch.setattr(git_seguro, "_exec", espia)
    async def todo():
        svc = CambiosService()
        await svc.cambios(str(r), refrescar=True)
        await svc.archivo(str(r), "a.txt")
    asyncio.run(todo())
    assert vistos
    assert {git_seguro.subcomando(a) for a in vistos} <= git_seguro.SUBCOMANDOS_LECTURA
    assert all("core.fsmonitor=false" in a and "core.hooksPath=/dev/null" in a for a in vistos)
    diffs = [a for a in vistos if git_seguro.subcomando(a) in ("diff", "log")]
    assert diffs and all({"--no-ext-diff", "--no-textconv", "--no-color"} <= set(a) for a in diffs)
    assert all("filter.x.clean=" in a and "filter.y.process=" in a for a in diffs)


def test_correr_git_rechaza_subcomandos_que_escriben():
    from orquestador.git_seguro import correr_git
    for args in (["fetch"], ["checkout", "x"], ["-c", "a=b", "stash"], ["config", "user.name", "x"]):
        with pytest.raises(ValueError):
            asyncio.run(correr_git("/", args))


def test_entorno_sin_config_de_sistema():
    from orquestador.git_seguro import entorno
    os.environ["GIT_DIR"] = "/nope"
    try:
        env = entorno()
    finally:
        del os.environ["GIT_DIR"]
    assert "GIT_DIR" not in env
    assert env["GIT_CONFIG_NOSYSTEM"] == "1" and env["GIT_ATTR_NOSYSTEM"] == "1"
    assert env["GIT_NO_REPLACE_OBJECTS"] == "1" and env["GIT_TERMINAL_PROMPT"] == "0"


def _mrs_sobre(tmp_path, r):
    from orquestador.mrs import MrsService
    git(r, "remote", "add", "origin", "git@gitlab.com:grupo/proyecto.git")
    return MrsService(tmp_path, repos_fijos=lambda: [str(r)])


def test_el_contexto_de_mr_no_ejecuta_nada_del_repo(hostil, tmp_path):
    r, marcas = hostil
    git(r, "commit", "-qam", "feat: cuatro")
    svc = _mrs_sobre(tmp_path, r)
    for p in marcas.iterdir():
        p.unlink()

    async def cuerpo():
        ctx = await svc.contexto_git(str(r), "feature/x", "main")
        assert "+cuatro" in ctx["diff"] and "feat: cuatro" in ctx["log"] and "a.txt" in ctx["stat"]
        await svc.repos()
        await svc.ramas(str(r))
    asyncio.run(cuerpo())
    assert _corridas(marcas) == []


def test_el_script_del_kit_corre_con_el_entorno_fijo(hostil, tmp_path, monkeypatch):
    """`_target_flow` corre el script del kit sobre el repo de la sesión: sin GIT_* heredados y sin transportes."""
    from orquestador.mrs import MrsService
    r, _marcas = hostil
    volcado = tmp_path / "entorno.txt"
    script = tmp_path / "flow.sh"
    script.write_text(f"#!/bin/sh\nenv > '{volcado}'\necho '{{\"target\": \"main\"}}'\n")
    script.chmod(0o755)
    monkeypatch.setenv("GIT_CONFIG_PARAMETERS", "'core.fsmonitor'='/tmp/x'")
    svc = MrsService(tmp_path, repos_fijos=lambda: [str(r)], flow_bin=str(script))
    assert asyncio.run(svc._target_flow(str(r), "feature/x")) == "main"
    env = dict(l.split("=", 1) for l in volcado.read_text().splitlines() if "=" in l)
    assert "GIT_CONFIG_PARAMETERS" not in env
    assert env["GIT_ALLOW_PROTOCOL"] == "none" and env["GIT_CONFIG_NOSYSTEM"] == "1"


def test_el_contexto_de_mr_trae_el_diff_con_el_git_de_la_maquina(tmp_path):
    """Sin trampas: el diff que lee el redactor de MRs sale entero (git 2.34 moría con `diff.external=`)."""
    r = tmp_path / "limpio"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("uno\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    git(r, "checkout", "-qb", "feature/x")
    (r / "a.txt").write_text("uno\ndos\n")
    git(r, "commit", "-qam", "feat: dos")
    svc = _mrs_sobre(tmp_path, r)
    from orquestador import mrs
    rc, out, _ = asyncio.run(mrs.real_local(["git", "diff", "main...feature/x", "--"], str(r)))
    assert rc == 0 and b"+dos" in out
    ctx = asyncio.run(svc.contexto_git(str(r), "feature/x", "main"))
    assert "+dos" in ctx["diff"]


def test_el_contexto_de_mr_no_lee_un_partial_clone(parcial, tmp_path):
    from orquestador import mrs
    r, marca = parcial
    rc, _, _ = asyncio.run(mrs.real_local(["git", "diff", "main", "--", "a.txt"], str(r)))
    assert rc != 0
    assert not marca.exists()


def test_mrs_lee_el_repo_de_la_sesion_con_git_blindado(monkeypatch):
    from orquestador import mrs
    vistos = []

    async def falso(args, stdin, cwd, env, timeout):
        vistos.append((args, env))
        return 0, b"", b""

    monkeypatch.setattr(mrs, "_exec", falso)
    asyncio.run(mrs.real_local(["git", "branch", "--show-current"], "/tmp"))
    args, env = vistos[0]
    assert args[0] == "git" and args[-2:] == ["branch", "--show-current"]
    assert "core.fsmonitor=false" in args and "core.hooksPath=/dev/null" in args
    assert env["GIT_CONFIG_NOSYSTEM"] == "1"


@pytest.fixture
def parcial(tmp_path):
    """Repo que se declara partial clone con un remoto `ext::` y al que le falta el blob de main:a.txt."""
    r = tmp_path / "parcial"
    r.mkdir()
    marca = tmp_path / "lazy"
    git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("uno\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    blob = git(r, "rev-parse", "main:a.txt").strip()
    git(r, "checkout", "-qb", "feature/x")
    (r / "a.txt").write_text("otro\n")
    git(r, "commit", "-qam", "feat: otro")
    (r / "a.txt").write_text("otro mas\n")
    for clave, valor in (("core.repositoryformatversion", "1"), ("extensions.partialClone", "origin"),
                         ("remote.origin.promisor", "true"), ("remote.origin.url", f"ext::sh -c touch% {marca}"),
                         ("protocol.ext.allow", "always")):
        git(r, "config", clave, valor)
    (r / ".git" / "objects" / blob[:2] / blob[2:]).unlink()
    return r, marca


def test_el_partial_clone_hostil_si_ejecuta_sin_blindaje(parcial):
    """Control: con un git común, el fetch lazy del blob que falta corre el remoto `ext::`."""
    r, marca = parcial
    subprocess.run(["git", "diff", "main", "--", "a.txt"], cwd=r, capture_output=True,
                   env={"HOME": str(r), "PATH": "/usr/bin:/bin"})
    assert marca.exists()


def test_partial_clone_no_se_lee_ni_ejecuta(parcial):
    r, marca = parcial

    async def cuerpo():
        svc = CambiosService()
        out = await svc.cambios(str(r), refrescar=True)
        assert out["repo"] is False
        assert out.get("aviso") == RARA
        await svc.firma(str(r))
    asyncio.run(cuerpo())
    assert not marca.exists()


def test_el_entorno_fijo_no_deja_usar_protocolos_aunque_el_repo_los_habilite(parcial):
    """Aunque se saltee el rechazo de la config, GIT_ALLOW_PROTOCOL=none frena el fetch lazy."""
    from orquestador.git_seguro import correr_git
    r, marca = parcial
    asyncio.run(correr_git(str(r), ["diff", "main", "--", "a.txt"]))
    assert not marca.exists()


@pytest.mark.parametrize("clave,valor", [("extensions.partialClone", "origin"), ("remote.origin.promisor", "true"),
                                         ("remote.origin.vcs", "x"), ("remote.origin.uploadpack", "/bin/x"),
                                         ("remote.Origen.receivepack", "/bin/x")])
def test_config_de_remotos_que_ejecutan_es_rara(hostil, clave, valor):
    r, _ = hostil
    git(r, "config", clave, valor)

    async def cuerpo():
        out = await CambiosService().cambios(str(r), refrescar=True)
        assert out["repo"] is False
        assert out.get("aviso") == RARA
    asyncio.run(cuerpo())


@pytest.mark.parametrize("respuesta", [(128, b""), (None, b"")])
def test_si_no_se_puede_leer_la_config_no_se_lee_el_repo(monkeypatch, respuesta):
    from orquestador import git_seguro

    async def falla(cmd, cwd, timeout):
        return respuesta

    monkeypatch.setattr(git_seguro, "_correr", falla)
    with pytest.raises(git_seguro.ConfigRara):
        asyncio.run(git_seguro.filtros("/"))


def test_sin_coincidencias_en_la_config_no_hay_filtros(monkeypatch):
    from orquestador import git_seguro

    async def nada(cmd, cwd, timeout):
        return 1, b""

    monkeypatch.setattr(git_seguro, "_correr", nada)
    assert asyncio.run(git_seguro.filtros("/")) == []
