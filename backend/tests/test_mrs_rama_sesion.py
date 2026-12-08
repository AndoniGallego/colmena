"""Sin sesión para un MR propio: el aviso ofrece abrir una en la rama del MR (pedido mr_sesion)."""
import asyncio
from unittest.mock import AsyncMock

from orquestador.mrs import Evento
from test_pedidos_pestana import apagada_app, enchufe, sender, wall  # noqa: F401

ITEM = {"ref": "7:1", "project_id": 7, "iid": 1, "repo": "grupo/repo7", "repo_corto": "repo7",
        "rama": "feature/arreglo", "titulo": "Arreglar login", "target": "main"}
EV = Evento("conflicto", "7:1", "Tu MR tiene conflictos", "repo7 !1 · Arreglar login", "autor", {"target": "main"})


def _preparar(app, push, monkeypatch, repos):
    mrs = app.state.mrs
    monkeypatch.setattr(mrs, "item", lambda pid, iid: dict(ITEM) if (pid, iid) == (7, 1) else None)

    async def _repos():
        return repos

    monkeypatch.setattr(mrs, "repos", _repos)
    monkeypatch.setattr(app.state.tacciones, "plan_cwds", lambda: [r["path"] for r in repos])
    monkeypatch.setattr(app.state.tacciones.worktrees, "rutas", lambda: set())
    dispatch = AsyncMock(return_value=1)
    monkeypatch.setattr(push, "dispatch_pestana", dispatch)
    return dispatch


def test_aprobar_mr_sesion_lleva_mensaje(apagada_app, monkeypatch):
    c, app, push, *_ = apagada_app
    dispatch = _preparar(app, push, monkeypatch, [{"path": "/tmp", "proyecto": "Grupo/Repo7", "rama": "main"}])
    pid = asyncio.run(app.state.pedir_sesion_mr(EV.ref, "Colmena: el MR !1 tiene conflictos con main."))
    assert pid and dispatch.await_count == 0, "sin push propio: avisa el aviso del MR"
    [fila] = [f for f in c.get("/api/pedidos-pestana").json() if f["id"] == pid]
    assert fila["accion"] == "mr_sesion"
    assert fila["mr_sesion"] == {"ref": "7:1", "repo": "/tmp", "rama": "feature/arreglo", "repo_corto": "repo7"}
    nueva = AsyncMock(return_value={"ok": True, "pane_id": "w2:p1", "pane_ids": ["w2:p1"], "ruta": "/tmp",
                                    "rama": "feature/arreglo", "tarea": "t"})
    app.state.tacciones.nueva_tarea = nueva
    app.state.mensajes.execute = AsyncMock(return_value={"ok": True})
    r = c.post(f"/api/pedidos-pestana/{pid}/abrir")
    assert r.status_code == 200, r.text
    body = nueva.await_args[0][1]
    assert body.base == "rama_mr" and body.rama == "feature/arreglo" and body.repo == "/tmp"
    assert body.tarea == "Colmena: el MR !1 tiene conflictos con main." and body.ticket is None
    assert app.state.pedidos_pestana.get(pid)["estado"] == "abierto"


def test_sin_clon_local_no_crea_pedido(apagada_app, monkeypatch):
    c, app, push, *_ = apagada_app
    dispatch = _preparar(app, push, monkeypatch, [{"path": "/tmp", "proyecto": "otro/repo", "rama": "main"}])
    assert asyncio.run(app.state.pedir_sesion_mr(EV.ref, "msg")) is None
    assert dispatch.await_count == 0
    assert c.get("/api/pedidos-pestana").json() == []


# ---------- envío real de origen (no falseado) ----------
def test_enviar_origen_real_acepta_mr_conflicto(apagada_app):
    c, app, push, *_ = apagada_app
    app.state.mensajes.execute = AsyncMock(return_value={"ok": True})
    asyncio.run(app.state.mrs.enviar_origen("w2:p1", "texto", "mrc-7-1-abcdefabcdef", "mr-conflicto"))
    assert app.state.mensajes.execute.await_args[0][0].origen == "mr-conflicto"


def test_enviar_origen_validacion_pydantic_es_gitlab_error(apagada_app):
    import pytest
    from orquestador.mrs import GitlabError
    c, app, push, *_ = apagada_app
    app.state.mensajes.execute = AsyncMock(return_value={"ok": True})
    with pytest.raises(GitlabError) as e:
        asyncio.run(app.state.mrs.enviar_origen("w2:p1", "texto", "x", "mr-conflicto"))
    assert e.value.status == 400


# ---------- carpeta para abrir sesión ----------
def test_pedir_sesion_elige_clon_y_no_la_copia(apagada_app, monkeypatch, tmp_path):
    c, app, push, *_ = apagada_app
    copia, clon = tmp_path / "copia", tmp_path / "clon"
    copia.mkdir()
    (copia / ".git").write_text("gitdir: x")
    (clon / ".git").mkdir(parents=True)
    _preparar(app, push, monkeypatch, [{"path": str(copia), "proyecto": "grupo/repo7", "rama": "x"},
                                       {"path": str(clon), "proyecto": "grupo/repo7", "rama": "main"}])
    monkeypatch.setattr(app.state.tacciones, "plan_cwds", lambda: [str(copia), str(clon)])
    monkeypatch.setattr(app.state.tacciones.worktrees, "rutas", lambda: set())
    pid = asyncio.run(app.state.pedir_sesion_mr(EV.ref, "msg"))
    assert pid
    [fila] = [f for f in c.get("/api/pedidos-pestana").json() if f["id"] == pid]
    assert fila["mr_sesion"]["repo"] == str(clon)


def test_pedir_sesion_ningun_candidato_permitido(apagada_app, monkeypatch, tmp_path):
    c, app, push, *_ = apagada_app
    copia = tmp_path / "copia"
    copia.mkdir()
    _preparar(app, push, monkeypatch, [{"path": str(copia), "proyecto": "grupo/repo7", "rama": "x"}])
    monkeypatch.setattr(app.state.tacciones, "plan_cwds", lambda: [str(copia)])
    monkeypatch.setattr(app.state.tacciones.worktrees, "rutas", lambda: {str(copia)})
    assert asyncio.run(app.state.pedir_sesion_mr(EV.ref, "msg")) is None


def test_aprobar_mr_sesion_rama_larga_es_400(apagada_app, monkeypatch):
    c, app, push, *_ = apagada_app
    larga = "feature/" + "x" * 90
    monkeypatch.setattr(app.state.mrs, "item", lambda pid, iid: {**ITEM, "rama": larga})

    async def _repos():
        return [{"path": "/tmp", "proyecto": "grupo/repo7", "rama": "main"}]

    monkeypatch.setattr(app.state.mrs, "repos", _repos)
    monkeypatch.setattr(app.state.tacciones, "plan_cwds", lambda: ["/tmp"])
    monkeypatch.setattr(app.state.tacciones.worktrees, "rutas", lambda: set())
    pid = asyncio.run(app.state.pedir_sesion_mr(EV.ref, "msg"))
    r = c.post(f"/api/pedidos-pestana/{pid}/abrir")
    assert r.status_code == 400 and "demasiado larga" in r.text
    assert app.state.pedidos_pestana.get(pid)["estado"] == "pendiente"
