import asyncio
import os
import subprocess
from pathlib import Path

import pytest

from orquestador.cambios import AlcanceInvalido, CambiosService, recortar_en_hunk


def git(cwd: Path, *args: str) -> str:
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t", "HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True, text=True).stdout


def correr(coro):
    return asyncio.run(coro)


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "repo"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("uno\ndos\n")
    (r / "b.txt").write_text("fijo\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    return r


def por_path(out):
    return {a["path"]: a for a in out["archivos"]}


def test_no_es_repo(tmp_path):
    out = correr(CambiosService().cambios(str(tmp_path)))
    assert out["repo"] is False and out["archivos"] == []


def test_en_la_base_sin_otra_candidata_muestra_lo_sin_commitear(repo):
    (repo / "a.txt").write_text("otro\n")
    out = correr(CambiosService().cambios(str(repo)))
    assert out["repo"] is True and out["rama"] == "main"
    assert out["base"] == "" and out["alcance"] == "sin_commitear"
    assert "No encontré la rama base" in out["aviso"]
    assert [a["path"] for a in out["archivos"]] == ["a.txt"]


def test_lista_sin_diffs_con_metadatos(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("uno\ndos\ntres\n")
    git(repo, "commit", "-qam", "feat: tres")
    (repo / "b.txt").write_text("cambiado\n")
    (repo / "nuevo con espacio.txt").write_text("hola\nmundo\n")
    out = correr(CambiosService().cambios(str(repo)))
    assert out["rama"] == "feature/x" and out["base"] == "main" and out["base_auto"] is True
    assert out["alcance"] == "todo" and len(out["head"]) >= 7
    assert [c["titulo"] for c in out["commits"]] == ["feat: tres"] and out["commits_total"] == 1
    assert out["sin_guardar"] == 2 and out["firma"]
    por = por_path(out)
    assert set(por) == {"a.txt", "b.txt", "nuevo con espacio.txt"}
    assert all("diff" not in a for a in out["archivos"])
    assert por["a.txt"]["estado"] == "M" and (por["a.txt"]["adds"], por["a.txt"]["dels"]) == (1, 0)
    assert (por["b.txt"]["adds"], por["b.txt"]["dels"]) == (1, 1)
    assert por["nuevo con espacio.txt"]["estado"] == "A" and por["nuevo con espacio.txt"]["adds"] == 2
    assert out["archivos_total"] == 3 and out["sin_seguimiento_total"] == 1


def test_archivo_trae_el_diff_de_uno(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("uno\ndos\ntres\n")
    (repo / "nuevo.txt").write_text("hola\n")
    svc = CambiosService()
    a = correr(svc.archivo(str(repo), "a.txt"))
    assert a["diff"].startswith("@@") and "+tres" in a["diff"] and a["truncado"] is False and a["head"]
    n = correr(svc.archivo(str(repo), "nuevo.txt"))
    assert n["diff"].startswith("@@ -0,0 +1,1 @@") and "+hola" in n["diff"]


@pytest.mark.parametrize("path", ["../../etc/passwd", "/etc/passwd", "b.txt", "no-existe.txt"])
def test_archivo_fuera_de_la_lista(repo, path):
    (repo / "a.txt").write_text("x\n")
    git(repo, "checkout", "-qb", "feature/x")
    with pytest.raises(KeyError):
        correr(CambiosService().archivo(str(repo), path))


def test_symlink_sin_seguimiento_que_apunta_afuera_no_se_lee(repo, tmp_path):
    secreto = tmp_path / "secreto.txt"
    secreto.write_text("clave\n")
    os.symlink(secreto, repo / "link.txt")
    git(repo, "checkout", "-qb", "feature/x")
    out = correr(CambiosService().archivo(str(repo), "link.txt"))
    assert "clave" not in out["diff"]


def test_borrado_y_binario(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "b.txt").unlink()
    (repo / "bin.dat").write_bytes(b"\x00\x01\x02")
    por = por_path(correr(CambiosService().cambios(str(repo))))
    assert por["b.txt"]["estado"] == "D" and por["b.txt"]["dels"] == 1
    assert por["bin.dat"]["binario"] is True


def test_recorte_en_el_ultimo_hunk_entero():
    diff = "@@ -1 +1 @@\n-a\n+b\n@@ -10 +10 @@\n-c\n+" + "d" * 100 + "\n"
    out, cortado = recortar_en_hunk(diff, 30)
    assert cortado and out == "@@ -1 +1 @@\n-a\n+b\n"
    assert recortar_en_hunk(diff, 10_000) == (diff, False)
    solo, cortado = recortar_en_hunk("@@ -1 +1 @@\n" + "+x\n" * 50, 20)
    assert cortado and solo.endswith("\n") and len(solo) <= 20


def test_tope_por_archivo_marca_truncado(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("x\n" * 5000)
    out = correr(CambiosService(max_diff=500).archivo(str(repo), "a.txt"))
    assert out["truncado"] is True and len(out["diff"]) <= 500


def test_tope_de_commits(repo):
    git(repo, "checkout", "-qb", "feature/y")
    for i in range(55):
        git(repo, "commit", "-q", "--allow-empty", "-m", f"c{i}")
    out = correr(CambiosService().cambios(str(repo)))
    assert len(out["commits"]) == 50 and out["commits_total"] == 55


def test_base_automatica_develop_si_la_feature_sale_de_develop(repo):
    git(repo, "checkout", "-qb", "develop")
    for i in range(3):
        git(repo, "commit", "-q", "--allow-empty", "-m", f"d{i}")
    git(repo, "checkout", "-qb", "feature/x")
    git(repo, "commit", "-q", "--allow-empty", "-m", "f1")
    out = correr(CambiosService().cambios(str(repo)))
    assert out["base"] == "develop" and out["commits_total"] == 1
    cand = {c["nombre"]: c["propios"] for c in out["base_candidatas"]}
    assert cand == {"develop": 1, "main": 4}


def test_base_automatica_main_si_la_feature_sale_de_main(repo):
    git(repo, "branch", "develop")
    git(repo, "checkout", "-q", "develop")
    git(repo, "commit", "-q", "--allow-empty", "-m", "d1")
    git(repo, "checkout", "-q", "main")
    git(repo, "checkout", "-qb", "feature/x")
    git(repo, "commit", "-q", "--allow-empty", "-m", "f1")
    out = correr(CambiosService().cambios(str(repo)))
    assert out["base"] == "main"


def test_base_por_origin_head(repo, tmp_path):
    clon = tmp_path / "clon"
    git(tmp_path, "clone", "-q", str(repo), str(clon))
    git(clon, "checkout", "-qb", "feature/z")
    out = correr(CambiosService().cambios(str(clon)))
    assert out["base"] == "origin/main"


def test_base_manual_gana_y_se_hereda_en_worktrees(repo, tmp_path):
    git(repo, "checkout", "-qb", "develop")
    git(repo, "commit", "-q", "--allow-empty", "-m", "d1")
    git(repo, "checkout", "-qb", "feature/x")
    guardadas: dict = {}
    svc = CambiosService(bases_get=guardadas.get)
    assert correr(svc.cambios(str(repo)))["base"] == "develop"
    clave = correr(svc.repo_principal(str(repo)))
    guardadas[clave] = "main"
    out = correr(svc.cambios(str(repo), refrescar=True))
    assert out["base"] == "main" and out["base_auto"] is False
    wt = tmp_path / "wt"
    git(repo, "worktree", "add", "-q", "-b", "feature/w", str(wt))
    assert correr(svc.repo_principal(str(wt))) == clave
    assert correr(svc.cambios(str(wt)))["base"] == "main"


def test_base_fuera_de_las_candidatas_es_invalida(repo):
    git(repo, "checkout", "-qb", "feature/x")
    with pytest.raises(AlcanceInvalido):
        correr(CambiosService().cambios(str(repo), base="--output=/tmp/x"))
    with pytest.raises(AlcanceInvalido):
        correr(CambiosService().cambios(str(repo), base="feature/x"))


def test_alcance_sin_commitear_excluye_lo_commiteado(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("commiteado\n")
    git(repo, "commit", "-qam", "c")
    (repo / "b.txt").write_text("sin commitear\n")
    out = correr(CambiosService().cambios(str(repo), alcance="sin_commitear"))
    assert [a["path"] for a in out["archivos"]] == ["b.txt"]


def test_alcance_commit(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("c1\n")
    git(repo, "commit", "-qam", "c1")
    (repo / "b.txt").write_text("c2\n")
    git(repo, "commit", "-qam", "c2")
    (repo / "nuevo.txt").write_text("sin seguimiento\n")
    svc = CambiosService()
    commits = correr(svc.cambios(str(repo)))["commits"]
    sha = next(c["sha"] for c in commits if c["titulo"] == "c1")
    out = correr(svc.cambios(str(repo), alcance=f"commit:{sha}"))
    assert out["alcance"] == f"commit:{sha}" and [a["path"] for a in out["archivos"]] == ["a.txt"]
    d = correr(svc.archivo(str(repo), "a.txt", alcance=f"commit:{sha}"))
    assert "+c1" in d["diff"]


@pytest.mark.parametrize("alcance", ["commit:--output=x", "commit:HEAD~1", "commit:abcdef1234", "todo;rm", "otro"])
def test_alcance_invalido(repo, alcance):
    git(repo, "checkout", "-qb", "feature/x")
    git(repo, "commit", "-q", "--allow-empty", "-m", "c")
    with pytest.raises(AlcanceInvalido):
        correr(CambiosService().cambios(str(repo), alcance=alcance))


def test_repo_sin_commits(tmp_path):
    r = tmp_path / "vacio"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    (r / "x.txt").write_text("hola\n")
    out = correr(CambiosService().cambios(str(r)))
    assert out["repo"] is True and [a["path"] for a in out["archivos"]] == ["x.txt"]
    assert out["alcance"] == "sin_commitear"


def test_tope_de_archivos_y_sin_seguimiento(repo):
    git(repo, "checkout", "-qb", "feature/x")
    d = repo / "node_modules"
    d.mkdir()
    for i in range(20):
        (d / f"f{i}.js").write_text("x\n")
    out = correr(CambiosService(max_archivos=10, max_sin_seguimiento=5).cambios(str(repo)))
    assert out["sin_seguimiento_total"] == 20 and len(out["archivos"]) <= 5
    assert out["archivos_total"] == 20
    assert "sin seguimiento" in out["aviso"]


def test_generados_marcados(repo):
    git(repo, "checkout", "-qb", "feature/x")
    (repo / ".gitattributes").write_text("gen/** linguist-generated\nno/** -linguist-generated\n")
    for p in ("package-lock.json", "uv.lock", "x.min.js", "gen/a.ts", "no/b.ts", "src.ts"):
        (repo / p).parent.mkdir(exist_ok=True)
        (repo / p).write_text("x\n")
    por = por_path(correr(CambiosService().cambios(str(repo))))
    assert {p for p, a in por.items() if a["generado"]} == {"package-lock.json", "uv.lock", "x.min.js", "gen/a.ts"}


def test_renombre_con_su_diff(repo):
    (repo / "a.txt").write_text("uno\ndos\n" + "linea\n" * 20)
    git(repo, "commit", "-qam", "largo")
    git(repo, "checkout", "-qb", "feature/x")
    git(repo, "mv", "a.txt", "c.txt")
    (repo / "c.txt").write_text("uno\ndos\n" + "linea\n" * 20 + "otra\n")
    git(repo, "commit", "-qm", "mv")
    por = por_path(correr(CambiosService().cambios(str(repo))))
    assert por["c.txt"]["estado"] == "R" and por["c.txt"]["viejo"] == "a.txt"
    assert "a.txt" not in por
    d = correr(CambiosService().archivo(str(repo), "c.txt"))
    assert "+otra" in d["diff"] and "-uno" not in d["diff"]


def test_submodulo_cambiado(repo, tmp_path):
    sub = tmp_path / "sub"
    sub.mkdir()
    git(sub, "init", "-q", "-b", "main")
    git(sub, "commit", "-q", "--allow-empty", "-m", "s1")
    git(repo, "-c", "protocol.file.allow=always", "submodule", "add", "-q", str(sub), "sub")
    git(repo, "commit", "-qm", "sub")
    git(repo, "checkout", "-qb", "feature/x")
    git(repo / "sub", "commit", "-q", "--allow-empty", "-m", "s2")
    git(repo, "commit", "-qam", "sube sub")
    por = por_path(correr(CambiosService().cambios(str(repo))))
    assert por["sub"]["estado"] == "S" and por["sub"]["submodulo"].startswith("de ")


def test_firma_cambia_con_cambios_y_no_sin_ellos(repo):
    git(repo, "checkout", "-qb", "feature/x")
    svc = CambiosService()
    f1 = correr(svc.firma(str(repo)))
    assert correr(svc.firma(str(repo))) == f1
    (repo / "a.txt").write_text("x\n")
    f2 = correr(svc.firma(str(repo)))
    assert f2 != f1
    git(repo, "commit", "-qam", "c")
    assert correr(svc.firma(str(repo))) not in (f1, f2)
    assert correr(svc.cambios(str(repo)))["firma"] == correr(svc.firma(str(repo)))


def test_cache_corto_y_refrescar(repo):
    git(repo, "checkout", "-qb", "feature/x")
    ahora = [100.0]
    svc = CambiosService(ttl=5, clock=lambda: ahora[0])
    primero = correr(svc.cambios(str(repo)))
    (repo / "a.txt").write_text("otro\n")
    assert correr(svc.cambios(str(repo))) == primero
    assert correr(svc.cambios(str(repo), refrescar=True))["sin_guardar"] == 1
    (repo / "a.txt").write_text("otro\nmas\n")
    ahora[0] += 6
    assert correr(svc.cambios(str(repo)))["archivos"][0]["adds"] == 2


def test_base_automatica_viene_con_su_nombre_aunque_haya_una_manual(repo):
    git(repo, "checkout", "-qb", "develop")
    git(repo, "commit", "-q", "--allow-empty", "-m", "d1")
    git(repo, "checkout", "-qb", "feature/x")
    svc = CambiosService()
    auto = correr(svc.cambios(str(repo)))
    assert auto["base"] == "develop" and auto["base_auto"] is True and auto["base_automatica"] == "develop"
    manual = correr(svc.cambios(str(repo), base="main"))
    assert manual["base"] == "main" and manual["base_auto"] is False and manual["base_automatica"] == "develop"


def test_sin_candidatas_la_automatica_va_vacia(repo):
    out = correr(CambiosService().cambios(str(repo)))
    assert out["base_automatica"] == "" and out["base"] == ""


def test_el_upstream_de_la_rama_no_es_candidata(repo, tmp_path):
    clon = tmp_path / "clon"
    git(tmp_path, "clone", "-q", str(repo), str(clon))
    (clon / "a.txt").write_text("otro\n")
    out = correr(CambiosService().cambios(str(clon)))
    assert "origin/main" not in {c["nombre"] for c in out["base_candidatas"]}
    assert out["alcance"] == "sin_commitear" and [a["path"] for a in out["archivos"]] == ["a.txt"]


def test_el_upstream_con_otro_nombre_sigue_siendo_candidata(repo, tmp_path):
    """`git checkout -b feature/SITE-1 origin/develop` deja origin/develop de upstream: es la base, no se descarta."""
    git(repo, "checkout", "-qb", "develop")
    (repo / "b.txt").write_text("de develop\n")
    git(repo, "commit", "-qam", "d1")
    git(repo, "checkout", "-q", "main")
    clon = tmp_path / "clon"
    git(tmp_path, "clone", "-q", str(repo), str(clon))
    git(clon, "checkout", "-qb", "feature/SITE-1", "origin/develop")
    assert git(clon, "rev-parse", "--abbrev-ref", "@{upstream}").strip() == "origin/develop"
    (clon / "a.txt").write_text("mio\n")
    git(clon, "commit", "-qam", "feat: mio")
    out = correr(CambiosService().cambios(str(clon)))
    assert "origin/develop" in {c["nombre"] for c in out["base_candidatas"]}
    assert out["base"] == "origin/develop" and out["commits_total"] == 1


def test_base_vacia_es_invalida_aunque_este_en_cache(repo):
    git(repo, "checkout", "-qb", "feature/x")
    svc = CambiosService()
    correr(svc.cambios(str(repo)))
    with pytest.raises(AlcanceInvalido):
        correr(svc.cambios(str(repo), base=""))


def test_sha_corto_de_siete_aunque_el_repo_pida_menos(repo):
    git(repo, "config", "core.abbrev", "4")
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("cambio\n")
    git(repo, "commit", "-qam", "feat: cambio")
    svc = CambiosService()
    sha = correr(svc.cambios(str(repo)))["commits"][0]["sha"]
    assert len(sha) == 7
    out = correr(svc.cambios(str(repo), alcance=f"commit:{sha}"))
    assert [a["path"] for a in out["archivos"]] == ["a.txt"]


def test_git_que_no_quiere_leer_el_repo_avisa(tmp_path):
    r = tmp_path / "ajeno"
    r.mkdir()
    (r / ".git").write_text("gitdir: /no/existe\n")
    out = correr(CambiosService().cambios(str(r)))
    assert out["repo"] is False and out["aviso"] == "git no quiso leer este repo"


def test_las_refs_van_despues_de_end_of_options(repo, monkeypatch):
    from orquestador import git_seguro
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("cambio\n")
    git(repo, "commit", "-qam", "feat: cambio")
    (repo / "b.txt").write_text("otro\n")
    vistos = []
    real = git_seguro._exec

    async def espia(cmd, cwd, timeout):
        vistos.append(cmd)
        return await real(cmd, cwd, timeout)

    monkeypatch.setattr(git_seguro, "_exec", espia)
    svc = CambiosService()
    out = correr(svc.cambios(str(repo)))
    correr(svc.archivo(str(repo), "a.txt"))
    sha = out["commits"][0]["sha"]
    correr(svc.archivo(str(repo), "a.txt", alcance=f"commit:{sha}"))
    correr(svc.archivo(str(repo), "b.txt", alcance="sin_commitear"))
    con_refs = [c for c in vistos if git_seguro.subcomando(c[1:]) in ("rev-list", "merge-base", "log", "diff")
                or (git_seguro.subcomando(c[1:]) == "rev-parse" and "--verify" in c)]
    assert len(con_refs) > 5
    assert all("--end-of-options" in c for c in con_refs), [c for c in con_refs if "--end-of-options" not in c]


FIXTURE_FRONT = Path(__file__).resolve().parents[2] / "frontend" / "src" / "api" / "fixtures" / "cambios-real.json"


def _forma(v):
    if isinstance(v, dict):
        return {k: _forma(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_forma(v[0])] if v else []
    return type(v).__name__


def test_el_fixture_del_front_tiene_la_forma_real_del_back(repo):
    """El front normaliza este fixture en sus tests: si el back cambia de forma, esto avisa."""
    import json
    git(repo, "checkout", "-qb", "develop")
    git(repo, "commit", "-q", "--allow-empty", "-m", "d1")
    git(repo, "checkout", "-qb", "feature/x")
    (repo / "a.txt").write_text("uno\ndos\ntres\n")
    git(repo, "commit", "-qam", "feat: tres")
    (repo / "nuevo.txt").write_text("hola\n")
    real = correr(CambiosService().cambios(str(repo), base="main"))
    fixture = json.loads(FIXTURE_FRONT.read_text())
    assert _forma(fixture) == _forma(real)
    assert fixture["base_auto"] is False and fixture["base_automatica"] == "develop" and fixture["base"] == "main"
