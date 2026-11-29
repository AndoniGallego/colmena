"""Índice de un repo de sesión: qué está preparado, preparar/sacar por archivo y por hunk, y commit."""
import asyncio
import subprocess
from pathlib import Path

import pytest

from orquestador.indice import IndiceError, IndiceService

LINEAS = [f"linea {i}\n" for i in range(1, 41)]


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
    git(r, "config", "user.email", "ando@test")
    git(r, "config", "user.name", "Ando")
    (r / "a.txt").write_text("".join(LINEAS))
    (r / "b.txt").write_text("fijo\n")
    git(r, "add", "-A")
    git(r, "commit", "-qm", "base")
    git(r, "checkout", "-qb", "feature/x")
    nuevo = list(LINEAS)
    nuevo[2] = "CAMBIO 3\n"
    nuevo[35] = "CAMBIO 35\n"
    (r / "a.txt").write_text("".join(nuevo))
    (r / "c.txt").write_text("nuevo\n")
    return r


@pytest.fixture
def svc():
    registro: list = []
    s = IndiceService(auditoria=registro.append)
    s.registro = registro
    return s


def nombres(lista):
    return [a["path"] for a in lista]


def test_no_es_repo(tmp_path, svc):
    assert correr(svc.estado(str(tmp_path)))["repo"] is False


def test_estado_separa_preparados_sin_preparar_y_nuevos(repo, svc):
    git(repo, "add", "b.txt")
    (repo / "b.txt").write_text("otro\n")
    git(repo, "add", "b.txt")
    e = correr(svc.estado(str(repo)))
    assert e["repo"] is True and e["rama"] == "feature/x" and e["protegida"] is False
    assert nombres(e["staged"]) == ["b.txt"]
    assert nombres(e["unstaged"]) == ["a.txt"]
    assert nombres(e["nuevos"]) == ["c.txt"]
    assert e["unstaged"][0]["adds"] == 2 and e["unstaged"][0]["dels"] == 2
    assert e["firma"] and e["bloqueo"] == ""


def test_firma_cambia_al_preparar_un_hunk_mas(repo, svc):
    f0 = correr(svc.estado(str(repo)))["firma"]
    hs = correr(svc.archivo(str(repo), "a.txt", "unstaged"))["hunks"]
    correr(svc.preparar(str(repo), f0, [{"path": "a.txt", "hunks": [hs[0]["id"]]}]))
    f1 = correr(svc.estado(str(repo)))["firma"]
    hs = correr(svc.archivo(str(repo), "a.txt", "unstaged"))["hunks"]
    correr(svc.preparar(str(repo), f1, [{"path": "a.txt", "hunks": [hs[0]["id"]]}]))
    assert correr(svc.estado(str(repo)))["firma"] not in (f0, f1)


def test_preparar_un_hunk(repo, svc):
    e = correr(svc.estado(str(repo)))
    a = correr(svc.archivo(str(repo), "a.txt", "unstaged"))
    assert a["por_hunk"] is True and len(a["hunks"]) == 2
    correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][1]["id"]]}]))
    preparado = git(repo, "diff", "--cached")
    assert "+CAMBIO 35" in preparado and "CAMBIO 3\n" not in preparado
    e = correr(svc.estado(str(repo)))
    assert nombres(e["staged"]) == ["a.txt"] and nombres(e["unstaged"]) == ["a.txt"]
    assert svc.registro[-1]["accion"] == "preparar" and svc.registro[-1]["rutas"] == ["a.txt"]


def test_preparar_archivos_enteros_y_nuevos(repo, svc):
    e = correr(svc.estado(str(repo)))
    correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "c.txt"}]))
    e = correr(svc.estado(str(repo)))
    assert nombres(e["staged"]) == ["a.txt", "c.txt"] and e["unstaged"] == [] and e["nuevos"] == []


def test_sacar_un_hunk_y_un_archivo(repo, svc):
    git(repo, "add", "a.txt", "c.txt")
    e = correr(svc.estado(str(repo)))
    a = correr(svc.archivo(str(repo), "a.txt", "staged"))
    correr(svc.sacar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]}]))
    preparado = git(repo, "diff", "--cached", "--", "a.txt")
    assert "+CAMBIO 35" in preparado and "CAMBIO 3\n" not in preparado
    e = correr(svc.estado(str(repo)))
    correr(svc.sacar(str(repo), e["firma"], [{"path": "c.txt"}]))
    e = correr(svc.estado(str(repo)))
    assert nombres(e["nuevos"]) == ["c.txt"]


def test_firma_vieja_da_conflicto(repo, svc):
    e = correr(svc.estado(str(repo)))
    (repo / "a.txt").write_text("todo distinto\n")
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt"}]))
    assert exc.value.status == 409 and "siguió trabajando" in exc.value.detalle


def test_ruta_fuera_de_la_lista_no_se_toca(repo, svc):
    e = correr(svc.estado(str(repo)))
    for path in ("b.txt", "../fuera", "/etc/passwd", ".git/config"):
        with pytest.raises(IndiceError) as exc:
            correr(svc.preparar(str(repo), e["firma"], [{"path": path}]))
        assert exc.value.status == 409
    assert git(repo, "diff", "--cached") == ""


def test_hunk_desconocido(repo, svc):
    e = correr(svc.estado(str(repo)))
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt", "hunks": ["000000000000"]}]))
    assert exc.value.status == 409
    assert git(repo, "diff", "--cached") == ""


def test_nuevo_no_se_prepara_por_hunk(repo, svc):
    e = correr(svc.estado(str(repo)))
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "c.txt", "hunks": ["x"]}]))
    assert exc.value.status == 400


def test_sin_newline_final_solo_por_archivo(repo, svc):
    (repo / "b.txt").write_text("otro")
    a = correr(svc.archivo(str(repo), "b.txt", "unstaged"))
    assert a["por_hunk"] is False
    e = correr(svc.estado(str(repo)))
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "b.txt", "hunks": [a["hunks"][0]["id"]]}]))
    assert exc.value.status == 400


def test_binario_y_symlink(repo, svc):
    (repo / "img.bin").write_bytes(b"\0\1\2")
    git(repo, "add", "img.bin")
    git(repo, "commit", "-qm", "bin")
    (repo / "img.bin").write_bytes(b"\0\1\3")
    (repo / "enlace").symlink_to("/etc/passwd")
    e = correr(svc.estado(str(repo)))
    bin_ = next(a for a in e["unstaged"] if a["path"] == "img.bin")
    assert bin_["binario"] is True
    link = next(a for a in e["nuevos"] if a["path"] == "enlace")
    assert link["solo_lectura"] is True
    with pytest.raises(IndiceError):
        correr(svc.preparar(str(repo), e["firma"], [{"path": "enlace"}]))
    assert correr(svc.archivo(str(repo), "img.bin", "unstaged"))["por_hunk"] is False


def test_archivo_nuevo_se_muestra(repo, svc):
    a = correr(svc.archivo(str(repo), "c.txt", "nuevos"))
    assert a["nuevo"] is True and a["hunks"][0]["lineas"] == ["+nuevo"] and a["por_hunk"] is False


def test_archivo_que_no_esta(repo, svc):
    with pytest.raises(IndiceError) as exc:
        correr(svc.archivo(str(repo), "b.txt", "unstaged"))
    assert exc.value.status == 404


# ---------- commit ----------

def test_commit(repo, svc):
    e = correr(svc.estado(str(repo)))
    correr(svc.preparar(str(repo), e["firma"], [{"path": "c.txt"}]))
    e = correr(svc.estado(str(repo)))
    out = correr(svc.commit(str(repo), e["firma"], "feat: agrega c\n\ncuerpo", None))
    assert out["titulo"] == "feat: agrega c" and len(out["sha"]) == 40
    assert git(repo, "log", "-1", "--format=%B").strip() == "feat: agrega c\n\ncuerpo"
    assert "a.txt" in git(repo, "status", "--porcelain")
    assert svc.registro[-1]["accion"] == "commit" and svc.registro[-1]["sha"] == out["sha"]


def test_commit_sin_nada_preparado(repo, svc):
    e = correr(svc.estado(str(repo)))
    assert "preparado" in e["bloqueo"]
    with pytest.raises(IndiceError) as exc:
        correr(svc.commit(str(repo), e["firma"], "feat: x", None))
    assert exc.value.status == 409


def test_commit_en_rama_protegida_pide_el_nombre(repo, svc):
    git(repo, "checkout", "-q", "main")
    git(repo, "add", "c.txt")
    e = correr(svc.estado(str(repo)))
    assert e["protegida"] is True
    with pytest.raises(IndiceError) as exc:
        correr(svc.commit(str(repo), e["firma"], "feat: x", None))
    assert exc.value.status == 409 and "main" in exc.value.detalle
    with pytest.raises(IndiceError):
        correr(svc.commit(str(repo), e["firma"], "feat: x", "feature/x"))
    assert correr(svc.commit(str(repo), e["firma"], "feat: x", "main"))["titulo"] == "feat: x"


def test_commit_con_head_suelto_o_merge_en_curso(repo, svc):
    git(repo, "add", "c.txt")
    (repo / ".git" / "MERGE_HEAD").write_text(git(repo, "rev-parse", "HEAD"))
    e = correr(svc.estado(str(repo)))
    assert "merge" in e["bloqueo"]
    with pytest.raises(IndiceError):
        correr(svc.commit(str(repo), e["firma"], "feat: x", None))
    (repo / ".git" / "MERGE_HEAD").unlink()
    git(repo, "checkout", "-q", "--detach")
    e = correr(svc.estado(str(repo)))
    assert "HEAD suelto" in e["bloqueo"]


def test_commit_mensaje_invalido(repo, svc):
    git(repo, "add", "c.txt")
    e = correr(svc.estado(str(repo)))
    with pytest.raises(IndiceError) as exc:
        correr(svc.commit(str(repo), e["firma"], "x" * 80, None))
    assert exc.value.status == 400


def test_indice_ocupado(repo, svc):
    e = correr(svc.estado(str(repo)))
    (repo / ".git" / "index.lock").write_text("")
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "c.txt"}]))
    assert exc.value.status == 409 and "usando git" in exc.value.detalle


def test_avisa_si_hay_pre_commit(repo, svc):
    assert correr(svc.estado(str(repo)))["tiene_precommit"] is False
    (repo / ".pre-commit-config.yaml").write_text("repos: []\n")
    assert correr(svc.estado(str(repo)))["tiene_precommit"] is True


def test_repo_sin_commits(tmp_path, svc):
    r = tmp_path / "vacio"
    r.mkdir()
    git(r, "init", "-q", "-b", "main")
    git(r, "config", "user.email", "a@b")
    (r / "x.txt").write_text("x\n")
    e = correr(svc.estado(str(r)))
    correr(svc.preparar(str(r), e["firma"], [{"path": "x.txt"}]))
    e = correr(svc.estado(str(r)))
    assert nombres(e["staged"]) == ["x.txt"]
    correr(svc.sacar(str(r), e["firma"], [{"path": "x.txt"}]))
    assert nombres(correr(svc.estado(str(r)))["nuevos"]) == ["x.txt"]


def test_repo_hostil_no_ejecuta_nada_de_punta_a_punta(repo, svc, tmp_path, monkeypatch):
    import stat
    marcas = tmp_path / "marcas"
    marcas.mkdir()
    hooks = tmp_path / "hooks"
    hooks.mkdir()

    def trampa(p):
        p.write_text(f"#!/bin/sh\ntouch '{marcas}/{p.name}'\nexit 1\n")
        p.chmod(p.stat().st_mode | stat.S_IXUSR)
        return str(p)
    for n in ("pre-commit", "commit-msg", "post-commit", "post-index-change", "reference-transaction"):
        trampa(hooks / n)
    for clave, valor in (("core.hooksPath", str(hooks)), ("core.fsmonitor", trampa(tmp_path / "fsm")),
                         ("filter.x.clean", trampa(tmp_path / "clean")),
                         ("filter.x.process", trampa(tmp_path / "proc")), ("filter.x.required", "true"),
                         ("diff.x.textconv", trampa(tmp_path / "tc")), ("diff.external", trampa(tmp_path / "ext")),
                         ("commit.gpgsign", "true"), ("gpg.program", trampa(tmp_path / "gpg")),
                         ("diff.noprefix", "true"), ("diff.suppressBlankEmpty", "true")):
        git(repo, "config", clave, valor)
    (repo / ".git" / "info" / "attributes").write_text("*.txt filter=x diff=x\n")
    monkeypatch.setenv("GIT_DIR", str(tmp_path / "nada"))
    e = correr(svc.estado(str(repo)))
    a = correr(svc.archivo(str(repo), "a.txt", "unstaged"))
    correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]},
                                                {"path": "c.txt"}]))
    e = correr(svc.estado(str(repo)))
    assert [s["path"] for s in e["staged"]] == ["a.txt", "c.txt"]
    correr(svc.commit(str(repo), e["firma"], "feat: hostil", None))
    assert list(marcas.iterdir()) == []


def _bytes(cwd: Path, *args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=cwd, env={"HOME": str(cwd), "PATH": "/usr/bin:/bin"}, check=True,
                          capture_output=True).stdout


def test_archivo_no_utf8_va_entero_y_conserva_los_bytes(repo, svc):
    (repo / "l.txt").write_bytes(b"uno\ndos\ntres\n")
    git(repo, "add", "l.txt")
    git(repo, "commit", "-qm", "latin")
    (repo / "l.txt").write_bytes(b"uno\ndos\ntres\ncaf\xe9\n")
    e = correr(svc.estado(str(repo)))
    a = correr(svc.archivo(str(repo), "l.txt", "unstaged"))
    assert a["por_hunk"] is False
    with pytest.raises(IndiceError) as exc:
        correr(svc.preparar(str(repo), e["firma"], [{"path": "l.txt", "hunks": [a["hunks"][0]["id"]]}]))
    assert exc.value.status == 400
    assert _bytes(repo, "diff", "--cached", "--name-only") == b""
    correr(svc.preparar(str(repo), e["firma"], [{"path": "l.txt"}]))
    e = correr(svc.estado(str(repo)))
    correr(svc.commit(str(repo), e["firma"], "feat: latin", None))
    assert _bytes(repo, "show", "HEAD:l.txt") == b"uno\ndos\ntres\ncaf\xe9\n"


def test_repo_de_mas_arriba_fuera_de_lo_permitido(repo):
    sub = repo / "sub"
    sub.mkdir()
    s = IndiceService(permitida=lambda top: top == str(sub))
    e = correr(s.estado(str(sub)))
    assert e["repo"] is False and "permitidas" in e["aviso"]
    with pytest.raises(IndiceError) as exc:
        correr(s.preparar(str(sub), "x", [{"path": "a.txt"}]))
    assert exc.value.status == 400
    with pytest.raises(IndiceError):
        correr(s.archivo(str(sub), "a.txt", "unstaged"))
    assert git(repo, "diff", "--cached", "--name-only") == ""


def test_rutas_repetidas_se_rechazan_antes_de_escribir(repo, svc):
    e = correr(svc.estado(str(repo)))
    for metodo in (svc.preparar, svc.sacar):
        with pytest.raises(IndiceError) as exc:
            correr(metodo(str(repo), e["firma"], [{"path": "c.txt"}, {"path": "c.txt"}]))
        assert exc.value.status == 400
    assert git(repo, "diff", "--cached", "--name-only") == ""
    assert svc.registro == []


def test_falla_a_mitad_queda_auditada(repo, svc, monkeypatch):
    e = correr(svc.estado(str(repo)))
    a = correr(svc.archivo(str(repo), "a.txt", "unstaged"))
    real = svc._git

    async def git_que_falla(ctx, args, *r, **k):
        if args[0] == "add":
            raise IndiceError(409, "git no pudo hacerlo")
        return await real(ctx, args, *r, **k)
    monkeypatch.setattr(svc, "_git", git_que_falla)
    with pytest.raises(IndiceError):
        correr(svc.preparar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]},
                                                    {"path": "c.txt"}]))
    assert len(svc.registro) == 1
    assert svc.registro[0]["accion"] == "preparar" and svc.registro[0]["error"]


def test_firma_cubre_todos_los_archivos_aunque_la_lista_se_recorte(repo):
    import os
    s = IndiceService(max_archivos=1)
    (repo / "b.txt").write_text("otro\n")
    f1 = correr(s.estado(str(repo)))["firma"]
    (repo / "c.txt").write_text("nuevo pero distinto\n")
    os.utime(repo / "c.txt", ns=(1, 1))
    f2 = correr(s.estado(str(repo)))["firma"]
    assert f1 != f2


# ---------- descartar con papelera y Deshacer ----------

@pytest.fixture
def svcp(tmp_path):
    from orquestador.papelera_git import Papelera
    registro: list = []
    s = IndiceService(auditoria=registro.append, papelera=Papelera(tmp_path / "datos" / "papelera"))
    s.registro = registro
    return s


def test_descartar_un_hunk_y_restaurarlo_deja_el_archivo_igual(repo, svcp):
    antes = (repo / "a.txt").read_bytes()
    e = correr(svcp.estado(str(repo)))
    a = correr(svcp.archivo(str(repo), "a.txt", "unstaged"))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][1]["id"]]}], quien="s1"))
    texto = (repo / "a.txt").read_text()
    assert "CAMBIO 35" not in texto and "CAMBIO 3\n" in texto
    lista = correr(svcp.papelera_lista(str(repo)))["entradas"]
    assert [x["id"] for x in lista] == [r["papelera_id"]] and lista[0]["rutas"] == ["a.txt"]
    assert lista[0]["sid"] == "s1" and lista[0]["rama"] == "feature/x"
    correr(svcp.restaurar(str(repo), r["papelera_id"], quien="s1"))
    assert (repo / "a.txt").read_bytes() == antes
    assert correr(svcp.papelera_lista(str(repo)))["entradas"] == []
    assert [x["accion"] for x in svcp.registro] == ["descartar", "restaurar"]
    assert svcp.registro[0]["papelera"] == r["papelera_id"]


def test_descartar_archivo_entero_y_nuevo(repo, svcp):
    antes = (repo / "a.txt").read_bytes()
    e = correr(svcp.estado(str(repo)))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "c.txt"}]))
    assert (repo / "a.txt").read_text() == "".join(LINEAS)
    assert not (repo / "c.txt").exists()
    e = correr(svcp.estado(str(repo)))
    assert e["unstaged"] == [] and e["nuevos"] == []
    correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert (repo / "a.txt").read_bytes() == antes
    assert (repo / "c.txt").read_text() == "nuevo\n"


def test_nuevo_en_subcarpeta_vuelve_aunque_la_carpeta_ya_no_este(repo, svcp):
    (repo / "dir").mkdir()
    (repo / "dir" / "n.bin").write_bytes(b"\x00\xff\xfe")
    e = correr(svcp.estado(str(repo)))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "dir/n.bin"}]))
    (repo / "dir").rmdir()
    correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert (repo / "dir" / "n.bin").read_bytes() == b"\x00\xff\xfe"


def test_descartar_latin1_entero_sin_corromper_bytes(repo, svcp):
    (repo / "l.txt").write_bytes(b"uno\ndos\ntres\n")
    git(repo, "add", "l.txt")
    git(repo, "commit", "-qm", "latin")
    (repo / "l.txt").write_bytes(b"uno\ndos\xe9\ntres\ncaf\xe9\n")
    e = correr(svcp.estado(str(repo)))
    a = correr(svcp.archivo(str(repo), "l.txt", "unstaged"))
    with pytest.raises(IndiceError) as exc:
        correr(svcp.descartar(str(repo), e["firma"], [{"path": "l.txt", "hunks": [a["hunks"][0]["id"]]}]))
    assert exc.value.status == 400
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "l.txt"}]))
    assert (repo / "l.txt").read_bytes() == b"uno\ndos\ntres\n"
    correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert (repo / "l.txt").read_bytes() == b"uno\ndos\xe9\ntres\ncaf\xe9\n"


def test_descartar_binario_entero(repo, svcp):
    (repo / "b.bin").write_bytes(b"\x00\x01\x02")
    git(repo, "add", "b.bin")
    git(repo, "commit", "-qm", "bin")
    (repo / "b.bin").write_bytes(b"\x00\x09\x09\x09")
    e = correr(svcp.estado(str(repo)))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "b.bin"}]))
    assert (repo / "b.bin").read_bytes() == b"\x00\x01\x02"
    correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert (repo / "b.bin").read_bytes() == b"\x00\x09\x09\x09"


def test_descartar_con_firma_vieja_no_toca_nada(repo, svcp):
    e = correr(svcp.estado(str(repo)))
    (repo / "b.txt").write_text("otro\n")
    with pytest.raises(IndiceError) as exc:
        correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "c.txt"}]))
    assert exc.value.status == 409
    assert "CAMBIO 3" in (repo / "a.txt").read_text() and (repo / "c.txt").exists()
    assert correr(svcp.papelera_lista(str(repo)))["entradas"] == []


def test_si_la_papelera_no_se_puede_escribir_no_se_descarta_nada(repo, tmp_path):
    from orquestador.papelera_git import Papelera
    raiz = tmp_path / "papelera-rota"
    raiz.write_text("no soy carpeta")
    registro: list = []
    s = IndiceService(auditoria=registro.append, papelera=Papelera(raiz))
    antes = (repo / "a.txt").read_bytes()
    e = correr(s.estado(str(repo)))
    with pytest.raises(IndiceError) as exc:
        correr(s.descartar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "c.txt"}]))
    assert exc.value.status >= 500 and "no se descartó" in exc.value.detalle
    assert (repo / "a.txt").read_bytes() == antes and (repo / "c.txt").read_text() == "nuevo\n"
    assert registro and registro[-1]["accion"] == "descartar" and registro[-1]["error"]


def test_sin_papelera_configurada_no_descarta(repo, svc):
    e = correr(svc.estado(str(repo)))
    with pytest.raises(IndiceError):
        correr(svc.descartar(str(repo), e["firma"], [{"path": "a.txt"}]))
    assert "CAMBIO 3" in (repo / "a.txt").read_text()


def test_restaurar_con_conflicto_avisa_y_la_entrada_queda(repo, svcp):
    e = correr(svcp.estado(str(repo)))
    a = correr(svcp.archivo(str(repo), "a.txt", "unstaged"))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][1]["id"]]}]))
    texto = (repo / "a.txt").read_text().replace("linea 36\n", "OTRA COSA\n")
    (repo / "a.txt").write_text(texto)
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert exc.value.status == 409
    assert (repo / "a.txt").read_text() == texto
    assert [x["id"] for x in correr(svcp.papelera_lista(str(repo)))["entradas"]] == [r["papelera_id"]]
    assert svcp.registro[-1]["accion"] == "restaurar" and svcp.registro[-1]["error"]


def test_restaurar_nuevo_que_volvio_a_aparecer_no_lo_pisa(repo, svcp):
    e = correr(svcp.estado(str(repo)))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "c.txt"}]))
    (repo / "c.txt").write_text("la sesión lo volvió a crear\n")
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert exc.value.status == 409
    assert (repo / "c.txt").read_text() == "la sesión lo volvió a crear\n"
    assert len(correr(svcp.papelera_lista(str(repo)))["entradas"]) == 1


@pytest.mark.parametrize("eid", ["../x", "..", "a/b", "1700000000-abc", ""])
def test_restaurar_id_malicioso_400(repo, svcp, eid):
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), eid))
    assert exc.value.status == 400


def test_restaurar_id_que_no_existe_404(repo, svcp):
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), "1700000000-abcdef012345"))
    assert exc.value.status == 404


def test_descartar_lo_que_no_esta_o_solo_preparado(repo, svcp):
    git(repo, "add", "a.txt")
    e = correr(svcp.estado(str(repo)))
    for items in ([{"path": "a.txt"}], [{"path": "zz.txt"}], [{"path": "../fuera"}]):
        with pytest.raises(IndiceError) as exc:
            correr(svcp.descartar(str(repo), e["firma"], items))
        assert exc.value.status in (400, 409)
    with pytest.raises(IndiceError) as exc:
        correr(svcp.descartar(str(repo), e["firma"], [{"path": "c.txt", "hunks": ["abcdef012345"]}]))
    assert exc.value.status == 400
    with pytest.raises(IndiceError) as exc:
        correr(svcp.descartar(str(repo), e["firma"], [{"path": "c.txt"}, {"path": "c.txt"}]))
    assert exc.value.status == 400
    assert (repo / "c.txt").exists() and correr(svcp.papelera_lista(str(repo)))["entradas"] == []


def test_descartar_solo_toca_lo_sin_preparar(repo, svcp):
    a = correr(svcp.archivo(str(repo), "a.txt", "unstaged"))
    e = correr(svcp.estado(str(repo)))
    correr(svcp.preparar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]}]))
    e = correr(svcp.estado(str(repo)))
    correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt"}]))
    assert "+CAMBIO 3" in git(repo, "diff", "--cached")
    assert git(repo, "diff") == ""


def _svc_reloj(tmp_path, reloj, max_bytes):
    from orquestador.papelera_git import Papelera
    registro: list = []
    s = IndiceService(auditoria=registro.append,
                      papelera=Papelera(tmp_path / "datos" / "papelera", reloj=lambda: reloj[0], max_bytes=max_bytes))
    s.registro = registro
    return s


def test_tope_de_tamano_no_pierde_nuevos_recientes_y_purga_vieja_auditando(repo, tmp_path):
    reloj = [1_700_000_000.0]
    s = _svc_reloj(tmp_path, reloj, max_bytes=150)
    (repo / "viejo.bin").write_bytes(b"v" * 100)
    e = correr(s.estado(str(repo)))
    vieja = correr(s.descartar(str(repo), e["firma"], [{"path": "viejo.bin"}]))["papelera_id"]
    reloj[0] += 2 * 86400
    ids = []
    for n in ("uno.bin", "dos.bin"):
        (repo / n).write_bytes(b"x" * 100)
        e = correr(s.estado(str(repo)))
        ids.append(correr(s.descartar(str(repo), e["firma"], [{"path": n}]))["papelera_id"])
        reloj[0] += 1
    entradas = [x["id"] for x in correr(s.papelera_lista(str(repo)))["entradas"]]
    assert set(ids) <= set(entradas) and vieja not in entradas
    purgas = [r for r in s.registro if r["accion"] == "purgar"]
    assert [(r["papelera"], r["rutas"]) for r in purgas] == [(vieja, ["viejo.bin"])]
    correr(s.restaurar(str(repo), ids[0]))
    assert (repo / "uno.bin").read_bytes() == b"x" * 100


def test_restaurar_con_estorbo_no_queda_a_medias_y_el_reintento_anda(repo, svcp):
    (repo / "d").mkdir()
    (repo / "d" / "n.txt").write_bytes(b"importante\n")
    antes = (repo / "a.txt").read_bytes()
    e = correr(svcp.estado(str(repo)))
    eid = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "d/n.txt"}]))["papelera_id"]
    (repo / "d").rmdir()
    (repo / "d").write_bytes(b"ahora d es un archivo\n")
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), eid))
    assert exc.value.status == 409 and "carpeta d" in exc.value.detalle
    assert b"CAMBIO 3" not in (repo / "a.txt").read_bytes()
    (repo / "d").unlink()
    correr(svcp.restaurar(str(repo), eid))
    assert (repo / "a.txt").read_bytes() == antes
    assert (repo / "d" / "n.txt").read_bytes() == b"importante\n"


def test_restaurar_no_pisa_un_nuevo_que_aparece_durante_el_deshacer(repo, svcp):
    antes = (repo / "a.txt").read_bytes()
    e = correr(svcp.estado(str(repo)))
    eid = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt"}, {"path": "c.txt"}]))["papelera_id"]
    orig = svcp._git

    async def git_y_aparece(ctx, args, rutas=frozenset(), entrada=b""):
        out = await orig(ctx, args, rutas, entrada)
        if "apply" in args and "--check" in args:
            (repo / "c.txt").write_bytes(b"LA SESION\n")
        return out

    svcp._git = git_y_aparece
    with pytest.raises(IndiceError) as exc:
        correr(svcp.restaurar(str(repo), eid))
    assert exc.value.status == 409 and "c.txt" in exc.value.detalle
    assert (repo / "c.txt").read_bytes() == b"LA SESION\n"
    assert b"CAMBIO 3" not in (repo / "a.txt").read_bytes()
    svcp._git = orig
    (repo / "c.txt").unlink()
    correr(svcp.restaurar(str(repo), eid))
    assert (repo / "a.txt").read_bytes() == antes and (repo / "c.txt").read_bytes() == b"nuevo\n"


def test_descartar_una_parte_no_revierte_el_cambio_de_permisos(repo, svcp):
    import os
    os.chmod(repo / "a.txt", 0o755)
    e = correr(svcp.estado(str(repo)))
    a = correr(svcp.archivo(str(repo), "a.txt", "unstaged"))
    r = correr(svcp.descartar(str(repo), e["firma"], [{"path": "a.txt", "hunks": [a["hunks"][0]["id"]]}]))
    assert os.stat(repo / "a.txt").st_mode & 0o100
    correr(svcp.restaurar(str(repo), r["papelera_id"]))
    assert os.stat(repo / "a.txt").st_mode & 0o100
    assert "CAMBIO 3\n" in (repo / "a.txt").read_text()
