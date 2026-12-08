import json
import socket
import threading

import pytest

from orquestador.navegador_pc import VENCE
from orquestador.navegador_pc_cli import CODIGOS_SALIDA, main_navegador, timeout_para
from orquestador.rutas import socket_navegador

pytestmark = pytest.mark.unix


class Falso:
    def __init__(self, tmp_path, respuesta):
        self.env = {"XDG_RUNTIME_DIR": str(tmp_path), "COLMENA_SESION": "w1:p1"}
        d = tmp_path / "colmena"
        d.mkdir(exist_ok=True)
        self.srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.srv.bind(str(d / "navegador.sock"))
        self.srv.listen(4)
        self.pedido = None
        self.respuesta = respuesta
        threading.Thread(target=self._servir, daemon=True).start()

    def _servir(self):
        while True:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            buf = b""
            while b"\n" not in buf:
                trozo = c.recv(4096)
                if not trozo:
                    break
                buf += trozo
            self.pedido = json.loads(buf.split(b"\n")[0])
            c.sendall(json.dumps(self.respuesta).encode() + b"\n")
            c.close()

    def cerrar(self):
        self.srv.close()


@pytest.fixture
def falso(tmp_path):
    creados = []

    def crear(respuesta):
        for f in creados:
            f.cerrar()
        (tmp_path / "colmena" / "navegador.sock").unlink(missing_ok=True)
        f = Falso(tmp_path, respuesta)
        creados.append(f)
        return f

    yield crear
    for f in creados:
        f.cerrar()


def test_socket_navegador():
    assert str(socket_navegador({"XDG_RUNTIME_DIR": "/run/u"})) == "/run/u/colmena/navegador.sock"
    assert socket_navegador({}) is None


def test_sin_sesion_no_corre(capsys):
    assert main_navegador(["estado"], {"XDG_RUNTIME_DIR": "/x"}) == 2
    assert "sesión de Colmena" in capsys.readouterr().err


def test_sin_colmena_es_offline(tmp_path):
    assert main_navegador(["estado"], {"XDG_RUNTIME_DIR": str(tmp_path), "COLMENA_SESION": "w1:p1"}) == CODIGOS_SALIDA["offline"]


def test_ir_manda_la_url(falso, capsys):
    f = falso({"ok": True, "datos": {"url": "http://localhost:8080/", "titulo": "T"}})
    assert main_navegador(["ir", "http://localhost:8080/"], f.env) == 0
    assert f.pedido == {"op": "ir", "sesion": "w1:p1", "args": {"url": "http://localhost:8080/"}}
    assert capsys.readouterr().out.strip() == "ok http://localhost:8080/"


def test_clic_por_numero_y_por_punto(falso):
    f = falso({"ok": True, "datos": {"url": "http://localhost/", "titulo": ""}})
    assert main_navegador(["clic", "3"], f.env) == 0
    assert f.pedido["args"] == {"n": 3}
    assert main_navegador(["clic", "10", "20.5"], f.env) == 0
    assert f.pedido["args"] == {"x": 10, "y": 20.5}
    assert main_navegador(["clic"], f.env) == 2
    assert main_navegador(["clic", "a"], f.env) == 2


def test_escribir_tecla_atras(falso):
    f = falso({"ok": True, "datos": {"url": "http://localhost/", "titulo": ""}})
    assert main_navegador(["escribir", "hola mundo"], f.env) == 0
    assert f.pedido["args"] == {"texto": "hola mundo"}
    assert main_navegador(["tecla", "Enter"], f.env) == 0
    assert f.pedido == {"op": "tecla", "sesion": "w1:p1", "args": {"nombre": "Enter"}}
    assert main_navegador(["atras"], f.env) == 0
    assert f.pedido["op"] == "atras"


def test_leer_y_consola_imprimen_json(falso, capsys):
    datos = {"url": "http://localhost/", "titulo": "T", "texto": "hola", "elementos": [{"n": 1, "rol": "button", "nombre": "Ok"}]}
    f = falso({"ok": True, "datos": datos})
    assert main_navegador(["leer"], f.env) == 0
    assert json.loads(capsys.readouterr().out) == datos


def test_captura_imprime_la_ruta(falso, capsys):
    f = falso({"ok": True, "datos": {"url": "https://x/", "titulo": "X", "ruta": "/data/navegador-capturas/cap-1.png"}})
    assert main_navegador(["captura"], f.env) == 0
    out = capsys.readouterr().out
    assert out.strip() == "/data/navegador-capturas/cap-1.png"


def test_codigos_de_salida(falso, capsys):
    vistos = set()
    for codigo in ("frenado", "no_local", "sin_ventana", "ocupado", "vencido", "sin_pc", "password", "lectura_vieja"):
        f = falso({"ok": False, "error": codigo, "mensaje": "del backend"})
        rc = main_navegador(["clic", "1", "1"], f.env)
        assert rc not in (0, 2) or codigo in ("ocupado",)
        vistos.add(rc)
    assert len(vistos) >= 7
    err = capsys.readouterr().err
    assert "localhost" in err and "Frenar" in err


def test_sin_ventana_pide_a_ando_que_la_abra(falso, capsys):
    f = falso({"ok": False, "error": "sin_ventana", "mensaje": "x"})
    assert main_navegador(["ir", "http://localhost/"], f.env) == CODIGOS_SALIDA["sin_ventana"]
    assert "Pedile a Ando que abra el Navegador" in capsys.readouterr().err


def test_ocupado_muestra_quien(falso, capsys):
    f = falso({"ok": False, "error": "ocupado", "mensaje": "Ocupado por Tienda."})
    main_navegador(["atras"], f.env)
    assert "Tienda" in capsys.readouterr().err


def test_timeout_para():
    assert timeout_para("ir") == VENCE["ir"] + 5
    assert timeout_para("clic") == 15.0
