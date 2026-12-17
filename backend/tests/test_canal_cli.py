from orquestador.canal_cli import nombre_sesion


def test_nombre_sesion_del_tablero():
    board = {"workspaces": [{"tabs": [{"agents": [{"pane_id": "w1:p1", "title": "Mi sesión"}]}]}]}
    assert nombre_sesion(board, "w1:p1") == "Mi sesión"
    assert nombre_sesion(None, "w1:p1") == "w1:p1"
    assert nombre_sesion(board, "w9:p9") == "w9:p9"


def test_nombre_sesion_limpia_controles_y_trunca():
    board = {"workspaces": [{"tabs": [{"agents": [
        {"pane_id": "a", "title": "x\x07y\nz" + "w" * 100},
        {"pane_id": "b", "title": "\x07\n"},
    ]}]}]}
    n = nombre_sesion(board, "a")
    assert len(n) == 60 and "\x07" not in n and "\n" not in n
    assert nombre_sesion(board, "b") == "b"
