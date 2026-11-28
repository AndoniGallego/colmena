import json
import logging

import pytest

from orquestador import almacen


def test_archivo_sano_se_lee(tmp_path):
    p = tmp_path / "a.json"
    p.write_text('{"x": 1}', encoding="utf-8")
    assert almacen.leer_json(p, dict) == {"x": 1}
    assert not list(tmp_path.glob("a.json.roto-*"))


def test_archivo_ausente_es_none_sin_apartar(tmp_path):
    assert almacen.leer_json(tmp_path / "no.json", dict) is None
    assert list(tmp_path.iterdir()) == []


def test_json_invalido_se_aparta_y_se_loguea(tmp_path, caplog):
    p = tmp_path / "a.json"
    p.write_text("{ nope", encoding="utf-8")
    with caplog.at_level(logging.WARNING, logger="orquestador.almacen"):
        assert almacen.leer_json(p, dict) is None
    roto = list(tmp_path.glob("a.json.roto-*"))
    assert len(roto) == 1 and roto[0].read_text(encoding="utf-8") == "{ nope"
    assert not p.exists()
    assert roto[0].name in caplog.text


@pytest.mark.parametrize("raw,forma", [("[]", dict), ("5", dict), ('{"a": 1}', list), ("null", dict)])
def test_forma_inesperada_se_aparta(tmp_path, raw, forma):
    p = tmp_path / "a.json"
    p.write_text(raw, encoding="utf-8")
    assert almacen.leer_json(p, forma) is None
    assert list(tmp_path.glob("a.json.roto-*")) and not p.exists()


def test_dos_rotos_el_mismo_segundo_no_se_pisan(tmp_path):
    for _ in range(2):
        p = tmp_path / "a.json"
        p.write_text("{", encoding="utf-8")
        almacen.leer_json(p, dict)
    assert len(list(tmp_path.glob("a.json.roto-*"))) == 2


def test_ilegible_no_se_aparta(tmp_path):
    (tmp_path / "a.json").mkdir()
    assert almacen.leer_json(tmp_path / "a.json", dict, tragar_oserror=True) is None
    assert (tmp_path / "a.json").is_dir()
    with pytest.raises(OSError):
        almacen.leer_json(tmp_path / "a.json", dict)


def test_private_write_atomico_y_privado(tmp_path):
    p = tmp_path / "a.json"
    almacen.private_write(p, json.dumps({"a": 1}))
    assert json.loads(p.read_text(encoding="utf-8")) == {"a": 1}
    assert (p.stat().st_mode & 0o777) == 0o600
    assert not list(tmp_path.glob("*.tmp"))
