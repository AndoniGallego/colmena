import copy
import subprocess

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, SID, make_snapshot
from orquestador.app import create_app
from orquestador.board import BoardHub
from orquestador.config import Config, hash_pin
from orquestador.digest import DigestService
from orquestador.enchufe import FakeTerminales
from orquestador.state import StateStore


def _git(cwd, *args):
    env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
           "GIT_COMMITTER_EMAIL": "t@t", "HOME": str(cwd), "PATH": "/usr/bin:/bin"}
    subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True)


def _cliente(tmp_path, projects, carpeta, permitidas):
    snap = copy.deepcopy(make_snapshot())
    snap["agents"][0]["cwd"] = str(carpeta)
    enchufe = FakeTerminales.desde_snapshot(snap, poll=0.01)
    cfg = Config(pin=hash_pin(PIN), claude_projects_dir=str(projects), claude_cwd=str(tmp_path),
                 plan_cwds=[str(p) for p in permitidas])
    digests = DigestService(cfg.projects_dir())
    hub = BoardHub(enchufe, digests)
    hub.self_pane_id = "w2:p9"
    handoffs = tmp_path / "handoffs"
    handoffs.mkdir()
    app = create_app(cfg, b"secret", StateStore(tmp_path), hub=hub, digests=digests, dist=tmp_path / "nodist",
                     handoffs_dir=handoffs, uploads_dir=tmp_path / "uploads", enchufe=enchufe)
    c = TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000))
    c.__enter__()
    assert c.post("/api/login", json={"pin": PIN}).status_code == 200
    return c


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "repos" / "r"
    r.mkdir(parents=True)
    _git(r, "init", "-q", "-b", "main")
    (r / "a.txt").write_text("uno\n")
    _git(r, "add", "-A")
    _git(r, "commit", "-qm", "base")
    _git(r, "checkout", "-qb", "feature/x")
    (r / "a.txt").write_text("uno\ndos\n")
    return r


def test_cambios_de_la_sesion(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    r = c.get(f"/api/sesiones/{SID}/cambios")
    assert r.status_code == 200
    body = r.json()
    assert body["repo"] is True and body["rama"] == "feature/x" and body["sin_guardar"] == 1
    assert body["archivos"][0]["path"] == "a.txt" and "diff" not in body["archivos"][0]
    assert body["base"] == "main" and body["firma"]


def test_carpeta_no_permitida_403(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [tmp_path / "otra"])
    assert c.get(f"/api/sesiones/{SID}/cambios").status_code == 403


def test_sesion_inexistente_404_y_sid_invalido_400(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    assert c.get("/api/sesiones/nope-nope/cambios").status_code == 404
    assert c.get("/api/sesiones/x%20y/cambios").status_code == 400


def test_refrescar_ignora_el_cache(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    assert c.get(f"/api/sesiones/{SID}/cambios").json()["archivos"][0]["adds"] == 1
    (repo / "a.txt").write_text("uno\ndos\ntres\n")
    assert c.get(f"/api/sesiones/{SID}/cambios").json()["archivos"][0]["adds"] == 1
    assert c.get(f"/api/sesiones/{SID}/cambios?refrescar=1").json()["archivos"][0]["adds"] == 2


def test_carpeta_que_no_es_repo(tmp_path, projects):
    d = tmp_path / "repos" / "plano"
    d.mkdir(parents=True)
    c = _cliente(tmp_path, projects, d, [d.parent])
    body = c.get(f"/api/sesiones/{SID}/cambios").json()
    assert body["repo"] is False


def test_archivo_de_la_lista_y_404_si_no_esta(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    r = c.get(f"/api/sesiones/{SID}/cambios/archivo", params={"path": "a.txt"})
    assert r.status_code == 200 and "+dos" in r.json()["diff"] and r.json()["head"]
    for p in ("../../etc/passwd", "/etc/passwd", "b.txt"):
        assert c.get(f"/api/sesiones/{SID}/cambios/archivo", params={"path": p}).status_code == 404


def test_base_o_alcance_invalidos_400(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    assert c.get(f"/api/sesiones/{SID}/cambios", params={"base": "--output=x"}).status_code == 400
    assert c.get(f"/api/sesiones/{SID}/cambios", params={"alcance": "commit:HEAD~1"}).status_code == 400
    assert c.get(f"/api/sesiones/{SID}/cambios/archivo",
                 params={"path": "a.txt", "alcance": "x"}).status_code == 400


def test_solo_firma(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    firma = c.get(f"/api/sesiones/{SID}/cambios").json()["firma"]
    assert c.get(f"/api/sesiones/{SID}/cambios?solo_firma=1").json() == {"firma": firma}
    (repo / "a.txt").write_text("otro\n")
    assert c.get(f"/api/sesiones/{SID}/cambios?solo_firma=1").json()["firma"] != firma


def test_guardar_y_borrar_la_base(tmp_path, projects, repo):
    _git(repo, "branch", "develop", "main")
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    assert c.get(f"/api/sesiones/{SID}/cambios").json()["base_auto"] is True
    assert c.put(f"/api/sesiones/{SID}/cambios/base", json={"base": "otra"}).status_code == 400
    r = c.put(f"/api/sesiones/{SID}/cambios/base", json={"base": "develop"})
    assert r.status_code == 200
    body = c.get(f"/api/sesiones/{SID}/cambios?refrescar=1").json()
    assert body["base"] == "develop" and body["base_auto"] is False
    assert c.put(f"/api/sesiones/{SID}/cambios/base", json={"base": None}).status_code == 200
    assert c.get(f"/api/sesiones/{SID}/cambios?refrescar=1").json()["base_auto"] is True


def _pend(id_, t, texto="ojo", **kw):
    c = {"id": id_, "path": "a.txt", "lado": "nuevo", "desde": 2, "hasta": 2, "fragmento": "dos", "texto": texto,
         "actualizado": t, "estado": "pendiente"}
    c.update(kw)
    return c


def _tumba(id_, t, estado="borrado"):
    return {"id": id_, "actualizado": t, "estado": estado}


def _por_id(body):
    return {c["id"]: c for c in body["comentarios"]}


def _activos(body):
    return sorted(c["id"] for c in body["comentarios"] if c["estado"] == "pendiente")


def test_pendientes_en_el_servidor(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    url = f"/api/sesiones/{SID}/cambios/pendientes"
    assert c.get(url).json() == {"comentarios": [], "op": ""}
    r = c.put(url, json={"comentarios": [_pend("c1234567", 100)], "op": "cdabcdefgh"})
    assert r.status_code == 200 and r.json() == {"comentarios": [_pend("c1234567", 100)], "op": "cdabcdefgh"}
    assert c.get(url).json() == r.json()
    assert c.put(url, json={"comentarios": [_pend(f"c{i}", 1) for i in range(21)]}).status_code == 422
    assert c.put(url, json={"comentarios": [{"id": "c9", "actualizado": 1, "estado": "pendiente"}]}).status_code == 422
    assert c.get("/api/sesiones/x%20y/cambios/pendientes").status_code == 400


def test_pendientes_empezar_en_el_celu_y_terminar_en_la_pc(tmp_path, projects, repo):
    """Dos dispositivos con copias viejas: nada se pierde y nada borrado o mandado resucita."""
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    url = f"/api/sesiones/{SID}/cambios/pendientes"
    # Celu: dos comentarios.
    c.put(url, json={"comentarios": [_pend("c1", 100), _pend("c2", 100)]})
    # PC: lee, edita c1 y agrega c3.
    pc = _por_id(c.get(url).json())
    assert set(pc) == {"c1", "c2"}
    r = c.put(url, json={"comentarios": [_pend("c1", 200, "editado en la PC"), pc["c2"], _pend("c3", 210)]})
    assert _activos(r.json()) == ["c1", "c2", "c3"]
    # Celu, con su copia vieja (no vio la edición ni c3): borra c2.
    r = c.put(url, json={"comentarios": [_pend("c1", 100), _tumba("c2", 150)]})
    body = r.json()
    assert _activos(body) == ["c1", "c3"]
    assert _por_id(body)["c1"]["texto"] == "editado en la PC"
    assert _por_id(body)["c2"] == _tumba("c2", 150)
    # Un PUT viejo que llega tarde con c2 todavía pendiente (y más nuevo de reloj) no lo resucita.
    r = c.put(url, json={"comentarios": [_pend("c2", 999)]})
    assert _activos(r.json()) == ["c1", "c3"]
    assert _activos(c.get(url).json()) == ["c1", "c3"]


def test_mandados_no_vuelven_a_pendientes(tmp_path, projects, repo):
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    url = f"/api/sesiones/{SID}/cambios/pendientes"
    c.put(url, json={"comentarios": [_pend("c1", 100), _pend("c2", 100)]})
    c.put(url, json={"comentarios": [_tumba("c1", 300, "mandado")]})
    r = c.put(url, json={"comentarios": [_pend("c1", 400, "editado tarde"), _pend("c2", 100)]})
    assert _activos(r.json()) == ["c2"] and _por_id(r.json())["c1"]["estado"] == "mandado"


def test_pendientes_viejos_sin_estado_se_leen_como_pendientes(tmp_path, projects, repo):
    viejo = {"id": "c1", "path": "a.txt", "lado": "nuevo", "desde": 2, "hasta": 2, "fragmento": "", "texto": "x"}
    previo = StateStore(tmp_path)
    previo.set_pendientes_diff(SID, [viejo], "")
    previo.flush()
    c = _cliente(tmp_path, projects, repo, [repo.parent])
    body = c.get(f"/api/sesiones/{SID}/cambios/pendientes").json()
    assert body["comentarios"] == [{**viejo, "actualizado": 0, "estado": "pendiente"}]


def test_unir_pendientes_respeta_el_orden_de_aparicion_como_el_front():
    """La lista unida sale en el orden en que aparecen (guardados primero), no por reloj: igual que unirPendientes del front."""
    from orquestador.comentarios_diff import unir_pendientes
    com = {"path": "a.txt", "lado": "nuevo", "desde": 1, "hasta": 1, "fragmento": "", "texto": "x", "estado": "pendiente"}
    guardados = [{**com, "id": "b", "actualizado": 9}, {**com, "id": "a", "actualizado": 1}]
    nuevos = [{**com, "id": "c", "actualizado": 0}, {**com, "id": "a", "actualizado": 5}]
    unidos = unir_pendientes(guardados, nuevos)
    assert [r["id"] for r in unidos] == ["b", "a", "c"]
    assert unidos[1]["actualizado"] == 5
