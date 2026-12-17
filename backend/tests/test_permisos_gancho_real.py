"""De punta a punta: el gancho de Colmena con el payload real de PermissionRequest (sin tool_use_id)
hasta la decisión que vuelve a Claude Code por stdout."""

import asyncio
import io
import json
import shutil
import tempfile
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN, SID
from orquestador.ganchos import canal
from orquestador.ganchos import colmena_gancho as g
from orquestador.ganchos.enrutador import Enrutador
from test_ganchos_unix import _skip_sandbox

pytestmark = pytest.mark.unix

# Lo que manda Claude Code 2.1.34x: "JSON with tool_name, tool_input, and permission_suggestions".
PR_REAL = {
    "session_id": SID,
    "transcript_path": "/tmp/t.jsonl",
    "cwd": "/home/u/p",
    "permission_mode": "default",
    "hook_event_name": "PermissionRequest",
    "tool_name": "Bash",
    "tool_input": {"command": "glab mr note 12 -m hola", "description": "Comentar el MR"},
    "permission_suggestions": [
        {"type": "addRules", "rules": [{"toolName": "Bash", "ruleContent": "glab mr note:*"}],
         "behavior": "allow", "destination": "localSettings"}
    ],
}


@pytest.fixture
def corto():
    d = Path(tempfile.mkdtemp(prefix="cg", dir="/tmp"))
    yield d
    shutil.rmtree(d, ignore_errors=True)


def _correr_gancho(entrada: dict, xdg: Path, salida: list) -> threading.Thread:
    def correr():
        out = io.StringIO()
        g.main(
            stdin=io.StringIO(json.dumps(entrada)),
            stdout=out,
            environ={
                "XDG_RUNTIME_DIR": str(xdg),
                "COLMENA_GANCHO_ORIGEN": "global",
                "HERDR_PANE_ID": "w1:p1",
                "COLMENA_GANCHO_ESPERA": "5",
            },
            salir=lambda code: None,
        )
        salida.append(out.getvalue())

    t = threading.Thread(target=correr, daemon=True)
    t.start()
    return t


@pytest.mark.parametrize(
    "accion,esperado",
    [
        ("permitir", {"behavior": "allow"}),
        ("rechazar", {"behavior": "deny", "message": "no, gracias"}),
    ],
)
def test_payload_real_sin_tool_use_id_llega_a_la_app_y_vuelve_la_decision(app_con_push, corto, accion, esperado):
    app = app_con_push

    async def esc():
        if app.state.hub.board is None:
            await app.state.hub.refresh()
        enr = Enrutador(app.state.estados, app.state.permisos, app.state.hub)
        servidor = canal.ServidorGanchos(enr.manejar)
        try:
            await servidor.abrir(corto / "colmena" / "ganchos.sock")
        except (PermissionError, OSError) as e:
            return e  # el skip va afuera del portal: adentro lo mata
        try:
            salida: list = []
            hilo = _correr_gancho(PR_REAL, corto, salida)
            for _ in range(100):
                if app.state.permisos.abierto_para(SID) is not None:
                    break
                await asyncio.sleep(0.02)
            p = app.state.permisos.abierto_para(SID)
            assert p is not None, "el pedido no llegó a la app"
            assert p.herramienta == "Bash" and p.entrada["command"] == "glab mr note 12 -m hola"
            await app.state.permisos.decidir(p.id, accion, motivo="no, gracias")
            await asyncio.get_running_loop().run_in_executor(None, hilo.join, 5)
            assert salida, "el gancho no terminó"
            assert json.loads(salida[0]) == {
                "hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": esperado}
            }
        finally:
            await servidor.cerrar()

    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as client:
        assert client.post("/api/login", json={"pin": PIN}).status_code == 200
        client.get("/api/board")
        error = client.portal.call(esc)
    if error is not None:
        _skip_sandbox(error)
