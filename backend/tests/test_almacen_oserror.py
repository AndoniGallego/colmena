"""Un OSError al LEER (permisos, EIO) no debe vaciar el store ni dejar que el próximo guardado pise el archivo.

Propagan los que guardan datos que no se pueden recalcular (state, push, vapid): pisarlos perdería estado o
claves. Lo demás, incluidos uso y uso_claude (caché recalculable), lo traga a propósito (`tragar_oserror=True`) y
arranca vacío sin tocar el archivo.
"""
from pathlib import Path

import pytest

from orquestador import almacen
from tests.test_almacen_politica import FABRICAS, _push, _vapid


def _state(d):
    from orquestador.state import StateStore
    return "state.json", lambda: StateStore(d)


def _sin_permiso(monkeypatch, nombre):
    real = Path.read_text

    def falso(self, *a, **k):
        if self.name == nombre:
            raise PermissionError(13, "denegado")
        return real(self, *a, **k)

    monkeypatch.setattr(Path, "read_text", falso)


def test_leer_json_propaga_el_oserror_por_defecto(tmp_path, monkeypatch):
    (tmp_path / "a.json").write_text("{}", encoding="utf-8")
    _sin_permiso(monkeypatch, "a.json")
    with pytest.raises(PermissionError):
        almacen.leer_json(tmp_path / "a.json", dict)
    assert almacen.leer_json(tmp_path / "a.json", dict, tragar_oserror=True) is None


def test_ausente_sigue_siendo_vacio(tmp_path):
    assert almacen.leer_json(tmp_path / "no.json", dict) is None


PROPAGAN = [_state, _push, _vapid]


@pytest.mark.parametrize("fabrica", PROPAGAN, ids=lambda f: f.__name__.lstrip("_"))
def test_los_stores_que_propagaban_siguen_propagando(tmp_path, monkeypatch, fabrica):
    nombre, construir = fabrica(tmp_path)
    archivo = tmp_path / nombre
    archivo.write_text('{"subs": [], "days": {}}', encoding="utf-8")
    antes = archivo.stat().st_mtime_ns
    _sin_permiso(monkeypatch, nombre)
    with pytest.raises(OSError):
        construir()
    assert archivo.stat().st_mtime_ns == antes
    assert not list(tmp_path.glob("*.roto*"))


def test_vapid_no_regenera_claves_ante_un_error_de_lectura(tmp_path, monkeypatch):
    from orquestador.push import VapidKeys
    VapidKeys(tmp_path)
    original = (tmp_path / "vapid.json").read_bytes()
    _sin_permiso(monkeypatch, "vapid.json")
    with pytest.raises(OSError):
        VapidKeys(tmp_path)
    assert (tmp_path / "vapid.json").read_bytes() == original


TRAGAN = [f for f in FABRICAS if f not in (_push, _vapid)]


@pytest.mark.parametrize("fabrica", TRAGAN, ids=lambda f: f.__name__.lstrip("_"))
def test_los_que_ya_tragaban_arrancan_vacios_sin_tocar_el_archivo(tmp_path, monkeypatch, fabrica):
    nombre, vacio = fabrica(tmp_path)
    archivo = tmp_path / nombre
    archivo.write_text('{"x": 1}' if nombre != "mudanza.json" else "[]", encoding="utf-8")
    antes = archivo.read_bytes()
    _sin_permiso(monkeypatch, nombre)
    assert vacio()
    assert archivo.read_bytes() == antes
    assert not list(tmp_path.glob("*.roto*"))


@pytest.mark.parametrize("nombre", ["push.json", "vapid.json"])
def test_el_arranque_falla_con_un_error_claro_y_no_pisa_el_archivo(tmp_path, monkeypatch, nombre):
    from orquestador.app import create_app
    from orquestador.config import Config
    from orquestador.state import StateStore
    state = StateStore(tmp_path)
    (tmp_path / nombre).write_text("{}", encoding="utf-8")
    antes = (tmp_path / nombre).read_bytes()
    _sin_permiso(monkeypatch, nombre)
    with pytest.raises(OSError) as err:
        create_app(Config(), b"s", state, dist=tmp_path / "nodist", uploads_dir=tmp_path / "up",
                   handoffs_dir=tmp_path / "h")
    assert nombre in str(err.value)
    assert (tmp_path / nombre).read_bytes() == antes


def test_el_arranque_falla_con_un_error_claro_si_state_es_ilegible(tmp_path, monkeypatch):
    from orquestador.state import StateStore
    (tmp_path / "state.json").write_text("{}", encoding="utf-8")
    _sin_permiso(monkeypatch, "state.json")
    with pytest.raises(OSError) as err:
        StateStore(tmp_path)
    assert "state.json" in str(err.value)
