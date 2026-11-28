"""Fija dónde viven los sockets unix de Colmena: una sola regla, la del guardián."""
from pathlib import Path

import pytest

from orquestador import rutas
from orquestador.ganchos import colmena_gancho

XDG = {"XDG_RUNTIME_DIR": "/run/user/1000"}


@pytest.mark.parametrize(
    "fn,esperada",
    [
        (rutas.socket_ganchos, "/run/user/1000/colmena/ganchos.sock"),
        (rutas.socket_mcp, "/run/user/1000/colmena/mcp.sock"),
        (rutas.socket_recarga, "/run/user/1000/colmena/recarga.sock"),
        (rutas.socket_nudo, "/run/user/1000/colmena/nudo.sock"),
        (rutas.socket_guardian, "/run/user/1000/colmena-guardian/guardian.sock"),
    ],
)
def test_rutas_con_entorno_tipico(fn, esperada):
    assert fn(XDG) == Path(esperada)


@pytest.mark.parametrize(
    "fn",
    [rutas.socket_ganchos, rutas.socket_mcp, rutas.socket_recarga, rutas.socket_nudo, rutas.socket_guardian],
)
@pytest.mark.parametrize("entorno", [{}, {"XDG_RUNTIME_DIR": ""}])
def test_sin_runtime_dir_no_hay_ruta(fn, entorno):
    assert fn(entorno) is None


def test_sin_argumento_lee_os_environ(monkeypatch):
    monkeypatch.setenv("XDG_RUNTIME_DIR", "/run/user/7")
    assert rutas.socket_nudo() == Path("/run/user/7/colmena/nudo.sock")
    monkeypatch.delenv("XDG_RUNTIME_DIR")
    assert rutas.socket_nudo() is None


def test_el_gancho_stdlib_coincide_con_la_regla_central():
    # colmena_gancho es stdlib puro y conserva su copia: este test la ata a la central.
    assert colmena_gancho.ruta_socket(XDG) == str(rutas.socket_ganchos(XDG))
    assert colmena_gancho.ruta_socket({}) is None


@pytest.mark.parametrize("entorno", [{"XDG_RUNTIME_DIR": "run/user/1000"}, {"XDG_RUNTIME_DIR": "."}, {"XDG_RUNTIME_DIR": "../x"}])
def test_xdg_relativo_no_da_ruta(entorno):
    # La spec XDG exige ruta absoluta: una relativa se ignora, como si no estuviera.
    assert rutas.runtime_dir(entorno) is None
    assert rutas.socket_guardian(entorno) is None
    assert colmena_gancho.ruta_socket(entorno) is None


def test_xdg_con_barra_final_no_duplica():
    entorno = {"XDG_RUNTIME_DIR": "/run/user/1000/"}
    assert rutas.socket_ganchos(entorno) == Path("/run/user/1000/colmena/ganchos.sock")
    assert colmena_gancho.ruta_socket(entorno) == "/run/user/1000/colmena/ganchos.sock"
    assert colmena_gancho.ruta_socket(entorno) == str(rutas.socket_ganchos(entorno))
