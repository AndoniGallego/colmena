"""Qué IA hace cada trabajo: defaults, validación y archivo privado."""
import os
import stat

import pytest

from orquestador.dominio import TraspasoError
from orquestador.ias_config import IasConfig


def test_sin_archivo_son_los_defaults(tmp_path):
    assert IasConfig(tmp_path).de("obrera") == ("cursor", "")
    assert IasConfig(tmp_path).de("revisor") == ("claude", "")


def test_archivo_corrupto_o_desconocido_usa_defaults(tmp_path):
    (tmp_path / "ias.json").write_text("{no json")
    assert IasConfig(tmp_path).de("reunion") == ("claude", "")
    (tmp_path / "ias.json").write_text(
        '{"v":1,"trabajos":{"reunion":{"ia":"cursor"},"mrs":{"ia":"codex","modelo":"--x"},"otro":{}}}')
    c = IasConfig(tmp_path)
    assert c.de("reunion") == ("claude", "") and c.de("mrs") == ("claude", "")


def test_guardar_valida_y_escribe_atomico_0600(tmp_path):
    c = IasConfig(tmp_path, buscar=lambda ia: f"/b/{ia}")
    c.guardar({"mrs": {"ia": "codex", "modelo": "gpt-5"}})
    assert IasConfig(tmp_path).de("mrs") == ("codex", "gpt-5")
    assert stat.S_IMODE(os.stat(tmp_path / "ias.json").st_mode) == 0o600


@pytest.mark.parametrize("cambio,parte", [
    ({"obrera": {"ia": "gemini"}}, "aislamiento"), ({"reunion": {"ia": "cursor"}}, "no sirve"),
    ({"mrs": {"ia": "codex", "modelo": "-x"}}, "modelo"), ({"nada": {"ia": "claude"}}, "desconocido")])
def test_guardar_rechaza(tmp_path, cambio, parte):
    with pytest.raises(TraspasoError) as e:
        IasConfig(tmp_path, buscar=lambda ia: f"/b/{ia}").guardar(cambio)
    assert e.value.status == 400 and parte in e.value.detail


def test_no_instalada_solo_se_rechaza_si_cambia(tmp_path):
    c = IasConfig(tmp_path, buscar=lambda ia: None)
    c.guardar({"obrera": {"ia": "cursor", "modelo": ""}})
    with pytest.raises(TraspasoError, match="no está instalada"):
        c.guardar({"mrs": {"ia": "codex"}})


def test_estado_lista_ias_con_instalada_logueada_y_probada(tmp_path):
    e = IasConfig(tmp_path, buscar=lambda ia: "/b/x" if ia == "codex" else None, logueada=lambda ia: None).estado()
    codex = next(i for i in e["ias"] if i["id"] == "codex")
    assert codex == {"id": "codex", "nombre": "Codex", "instalada": True, "logueada": None, "obrera": True,
                     "probada": False, "contexto_soporta": ["compacta"]}
    assert e["trabajos"]["obrera"] == {"ia": "cursor", "modelo": ""} and "codex" in e["modelos"]


def test_obrera_sin_aislamiento_en_el_archivo_cae_al_default(tmp_path):
    (tmp_path / "ias.json").write_text('{"v":1,"trabajos":{"obrera":{"ia":"gemini"}}}')
    assert IasConfig(tmp_path).de("obrera") == ("cursor", "")


def _c(tmp_path):
    return IasConfig(tmp_path, buscar=lambda ia: f"/b/{ia}")


def test_contexto_defaults_vacios_y_soporte_por_ia(tmp_path):
    c = _c(tmp_path)
    assert c.contexto("claude") == {"avisa": None, "compacta": None}
    assert c.contexto("codex") == {"compacta": None}
    assert c.contexto("gemini") == {} and c.contexto("cursor") == {}
    e = c.estado()
    assert e["contexto"]["claude"] == {"avisa": None, "compacta": None}
    soporta = {i["id"]: i["contexto_soporta"] for i in e["ias"]}
    assert soporta == {"claude": ["avisa", "compacta"], "codex": ["compacta"], "gemini": [], "cursor": []}


def test_guardar_contexto_es_parcial_conserva_trabajos_y_vacio_borra(tmp_path):
    c = _c(tmp_path)
    c.guardar({"mrs": {"ia": "codex", "modelo": "gpt-5"}}, {"claude": {"avisa": 40, "compacta": 60}})
    c.guardar(None, {"codex": {"compacta": 70}})
    c2 = IasConfig(tmp_path)
    assert c2.contexto("claude") == {"avisa": 40, "compacta": 60} and c2.contexto("codex") == {"compacta": 70}
    assert c2.de("mrs") == ("codex", "gpt-5")
    c.guardar(None, {"claude": {"avisa": None}})
    assert c.contexto("claude") == {"avisa": None, "compacta": 60}
    c.guardar({}, {"claude": {"compacta": ""}})
    assert c.contexto("claude") == {"avisa": None, "compacta": None}


def test_contexto_que_no_es_un_objeto_da_un_error_propio(tmp_path):
    for malo in ("x", [1], 5):
        with pytest.raises(TraspasoError) as e:
            _c(tmp_path).guardar(None, malo)
        assert e.value.status == 400 and "contexto" in e.value.detail and "ese trabajo" not in e.value.detail


@pytest.mark.parametrize("contexto,parte", [
    ({"claude": {"avisa": 9}}, "de 10 a 90"), ({"claude": {"compacta": 91}}, "de 10 a 90"),
    ({"claude": {"compacta": "50"}}, "de 10 a 90"), ({"claude": {"compacta": True}}, "de 10 a 90"),
    ({"claude": {"compacta": 50.5}}, "de 10 a 90"),
    ({"claude": {"avisa": 60, "compacta": 60}}, "menor"), ({"claude": {"avisa": 70, "compacta": 60}}, "menor"),
    ({"codex": {"avisa": 40}}, "Codex no deja configurar"), ({"gemini": {"compacta": 40}}, "Gemini no deja configurar"),
    ({"cursor": {"compacta": 40}}, "Cursor no deja configurar"), ({"nada": {"compacta": 40}}, "No conozco")])
def test_guardar_contexto_rechaza(tmp_path, contexto, parte):
    c = _c(tmp_path)
    with pytest.raises(TraspasoError) as e:
        c.guardar(None, contexto)
    assert e.value.status == 400 and parte in e.value.detail
    assert not (tmp_path / "ias.json").exists()


def test_orden_se_valida_contra_lo_ya_guardado(tmp_path):
    c = _c(tmp_path)
    c.guardar(None, {"claude": {"compacta": 50}})
    with pytest.raises(TraspasoError):
        c.guardar(None, {"claude": {"avisa": 50}})


def test_contexto_corrupto_o_fuera_de_rango_se_ignora(tmp_path):
    (tmp_path / "ias.json").write_text(
        '{"v":1,"contexto":{"claude":{"avisa":5,"compacta":"x"},"codex":{"compacta":99},"gemini":{"compacta":50}}}')
    c = IasConfig(tmp_path)
    assert c.contexto("claude") == {"avisa": None, "compacta": None}
    assert c.contexto("codex") == {"compacta": None} and c.contexto("gemini") == {}
    (tmp_path / "ias.json").write_text('{"v":1,"contexto":{"claude":{"avisa":60,"compacta":40}}}')
    assert IasConfig(tmp_path).contexto("claude") == {"avisa": None, "compacta": None}
    (tmp_path / "ias.json").write_text('{"v":1,"contexto":[1]}')
    assert IasConfig(tmp_path).estado()["contexto"]["claude"] == {"avisa": None, "compacta": None}
