"""Partir un diff en hunks con id estable y rearmar un parche con un subconjunto (aplicable con git apply)."""
import subprocess
from pathlib import Path

import pytest

from orquestador import hunks


def git(cwd: Path, *args: str, entrada: bytes = None) -> str:
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t", "HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True,
                          input=entrada).stdout.decode()


LINEAS = [f"linea {i}\n" for i in range(1, 41)]


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "r"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("".join(LINEAS))
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    nuevo = list(LINEAS)
    nuevo[2] = "CAMBIO 3\n"
    nuevo.insert(20, "AGREGADA\n")
    nuevo[35] = "CAMBIO 35\n"
    (r / "a.txt").write_text("".join(nuevo))
    return r


def test_partir_separa_cabecera_y_hunks(repo):
    cab, hs = hunks.partir(git(repo, "diff", "--", "a.txt"))
    assert cab.startswith("diff --git a/a.txt b/a.txt")
    assert "--- a/a.txt" in cab and "+++ b/a.txt" in cab
    assert len(hs) == 3
    assert all(h.encabezado.startswith("@@ ") for h in hs)
    assert any(ln == "+AGREGADA" for ln in hs[1].lineas)


def test_ids_estables_aunque_se_corra_el_offset(repo):
    _, antes = hunks.partir(git(repo, "diff", "--", "a.txt"))
    # Preparar el primer hunk corre las posiciones de los siguientes en el diff índice→worktree.
    git(repo, "apply", "--cached", "-", entrada=hunks.parche(*hunks.partir(git(repo, "diff", "--", "a.txt")),
                                                            elegidos=[antes[1].id]).encode())
    _, despues = hunks.partir(git(repo, "diff", "--", "a.txt"))
    assert {h.id for h in despues} == {antes[0].id, antes[2].id}
    assert len({h.id for h in antes}) == 3


def test_parche_de_un_subconjunto_se_aplica_al_indice(repo):
    cab, hs = hunks.partir(git(repo, "diff", "--", "a.txt"))
    p = hunks.parche(cab, hs, elegidos=[hs[2].id])
    git(repo, "apply", "--cached", "--check", "-", entrada=p.encode())
    git(repo, "apply", "--cached", "-", entrada=p.encode())
    preparado = git(repo, "diff", "--cached", "--", "a.txt")
    assert "+CAMBIO 35" in preparado and "CAMBIO 3\n" not in preparado and "AGREGADA" not in preparado


def test_parche_en_reverso_saca_del_indice_solo_lo_elegido(repo):
    git(repo, "add", "a.txt")
    cab, hs = hunks.partir(git(repo, "diff", "--cached", "--", "a.txt"))
    p = hunks.parche(cab, hs, elegidos=[hs[0].id], reverso=True)
    git(repo, "apply", "--cached", "-R", "--check", "-", entrada=p.encode())
    git(repo, "apply", "--cached", "-R", "-", entrada=p.encode())
    preparado = git(repo, "diff", "--cached", "--", "a.txt")
    assert "CAMBIO 3\n" not in preparado and "+AGREGADA" in preparado and "+CAMBIO 35" in preparado


def test_recalcula_las_posiciones_nuevas():
    cab = "diff --git a/x b/x\n--- a/x\n+++ b/x\n"
    diff = cab + "@@ -1,2 +1,3 @@\n a\n+b\n c\n@@ -10,3 +11,2 @@ def f\n x\n-y\n z\n"
    c, hs = hunks.partir(diff)
    p = hunks.parche(c, hs, elegidos=[hs[1].id])
    assert "@@ -10,3 +10,2 @@ def f\n" in p
    p2 = hunks.parche(c, hs, elegidos=[hs[0].id, hs[1].id])
    assert "@@ -10,3 +11,2 @@ def f\n" in p2
    r = hunks.parche(c, hs, elegidos=[hs[1].id], reverso=True)
    assert "@@ -11,3 +11,2 @@ def f\n" in r
    r2 = hunks.parche(c, hs, elegidos=[hs[0].id, hs[1].id], reverso=True)
    assert "@@ -10,3 +11,2 @@ def f\n" in r2


def test_id_desconocido_falla():
    c, hs = hunks.partir("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n")
    with pytest.raises(KeyError):
        hunks.parche(c, hs, elegidos=["nope"])
    with pytest.raises(ValueError):
        hunks.parche(c, hs, elegidos=[])


def test_hunks_repetidos_tienen_ids_distintos():
    diff = ("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-a\n+b\n")
    _, hs = hunks.partir(diff)
    assert len({h.id for h in hs}) == 2


def test_sin_newline_al_final_no_se_parte():
    diff = "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n"
    _, hs = hunks.partir(diff)
    assert hunks.por_hunk(diff) is False
    assert hunks.por_hunk("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n") is True
    assert hs[0].lineas[-2] == "\\ No newline at end of file"


def test_binario_no_se_parte():
    diff = "diff --git a/x.png b/x.png\nindex 1..2 100644\nBinary files a/x.png and b/x.png differ\n"
    cab, hs = hunks.partir(diff)
    assert hs == [] and hunks.por_hunk(diff) is False


@pytest.mark.parametrize("reverso", [False, True])
def test_todo_subconjunto_se_aplica(repo, reverso):
    """Propiedad: cualquier subconjunto (con inserciones y borrados puros) se aplica y saca justo esos hunks."""
    import itertools
    nuevo = list(LINEAS)
    del nuevo[5:7]
    nuevo.insert(15, "SOLO AGREGA\n")
    nuevo[30] = "CAMBIO\n"
    (repo / "a.txt").write_text("".join(nuevo))
    args = ["diff", "--cached"] if reverso else ["diff"]
    flags = ["--cached", "-R"] if reverso else ["--cached"]
    for k in (1, 2, 3):
        if reverso:
            git(repo, "add", "a.txt")
        cab, hs = hunks.partir(git(repo, *args, "--", "a.txt"))
        assert len(hs) == 3
        for combo in itertools.combinations(hs, k):
            p = hunks.parche(cab, hs, elegidos=[h.id for h in combo], reverso=reverso).encode()
            git(repo, "apply", *flags, "--check", "--recount", "-", entrada=p)
            git(repo, "apply", *flags, "--recount", "-", entrada=p)
            quedan = {h.id for h in hunks.partir(git(repo, *args, "--", "a.txt"))[1]}
            assert quedan == {h.id for h in hs} - {h.id for h in combo}
            git(repo, "reset", "-q", "--", "a.txt")
            if reverso:
                git(repo, "add", "a.txt")


def test_vista_para_el_cliente():
    _, hs = hunks.partir("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1 +1 @@ ctx\n-a\n+b\n")
    v = hs[0].vista()
    assert v == {"id": hs[0].id, "encabezado": "@@ -1 +1 @@ ctx", "lineas": ["-a", "+b"], "adds": 1, "dels": 1}
