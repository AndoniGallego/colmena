import json
from datetime import datetime, timedelta, timezone

from conftest import ORIGIN

from orquestador.consumo import (cpu_pm_proc, parse_ram_mb, parse_ticks, resumen_consumo, version_clave)
from orquestador.telemetria import Telemetria

AHORA = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)


def test_parse_ticks_con_comm_con_espacios_y_parentesis():
    campos = ["S", "1", "1", "1", "0", "-1", "0", "0", "0", "0", "0", "150", "50"] + ["0"] * 10
    texto = "42 (mi (proc) raro) " + " ".join(campos)
    assert parse_ticks(texto) == 200


def test_parse_ticks_basura_es_none():
    assert parse_ticks("") is None
    assert parse_ticks("1 (x) S 1") is None


def test_parse_ram_mb_usa_paginas_residentes():
    assert parse_ram_mb("5000 2560 100 1 0 0 0", 4096) == 10
    assert parse_ram_mb("x", 4096) is None


def test_cpu_pm_proc():
    # 100 ticks a 100 Hz en 10 s sobre 2 núcleos: 1 s de 20 s de CPU = 50 por mil
    assert cpu_pm_proc(100, 10.0, 100, 2) == 50
    assert cpu_pm_proc(5, 0, 100, 2) == 0


def test_version_clave_ordena_numericamente():
    assert sorted(["0.1.10", "0.1.9", "0.2.0"], key=version_clave) == ["0.1.9", "0.1.10", "0.2.0"]


def _tele(tmp_path):
    return Telemetria(tmp_path / "tele", wall=lambda: AHORA, activa=lambda: True)


def _consumos(t, version, n, ram, cpu=10, dias_atras=1, webview=100):
    for i in range(n):
        ts = (AHORA - timedelta(days=dias_atras, minutes=i)).isoformat(timespec="seconds")
        assert t.anotar("consumo", fuente="windows", ts=ts, cpu_pm=cpu, ram_mb=ram, webview_mb=webview,
                        procesos=4, version=version)


def test_resumen_sin_datos(tmp_path):
    r = resumen_consumo(_tele(tmp_path).directorio, AHORA, back={"cpu_pm": 1, "ram_mb": 80})
    assert r["app"] is None and r["versiones"] == [] and r["regresion"] is None
    assert r["back"] == {"cpu_pm": 1, "ram_mb": 80}


def test_resumen_ultima_muestra_y_medianas_por_version(tmp_path):
    t = _tele(tmp_path)
    _consumos(t, "0.1.9", 7, ram=100, dias_atras=5)
    _consumos(t, "0.1.10", 7, ram=120)
    r = resumen_consumo(t.directorio, AHORA, back=None)
    assert r["app"]["version"] == "0.1.10" and r["app"]["ram_mb"] == 120
    assert [v["version"] for v in r["versiones"]] == ["0.1.9", "0.1.10"]
    assert r["versiones"][0]["ram_mb"] == 100 and r["versiones"][0]["muestras"] == 7
    assert r["regresion"] is None


def test_regresion_si_la_nueva_gasta_mas_de_1_5_veces(tmp_path):
    t = _tele(tmp_path)
    _consumos(t, "0.1.9", 7, ram=100, dias_atras=5)
    _consumos(t, "0.1.10", 7, ram=160)
    reg = resumen_consumo(t.directorio, AHORA, back=None)["regresion"]
    assert reg["version"] == "0.1.10" and reg["anterior"] == "0.1.9" and reg["metrica"] == "ram_mb"


def test_sin_regresion_con_pocas_muestras_o_igual_a_1_5(tmp_path):
    t = _tele(tmp_path)
    _consumos(t, "0.1.9", 7, ram=100, dias_atras=5)
    _consumos(t, "0.1.10", 3, ram=300)
    assert resumen_consumo(t.directorio, AHORA, back=None)["regresion"] is None
    t2 = _tele(tmp_path / "otro")
    _consumos(t2, "0.1.9", 7, ram=100, dias_atras=5)
    _consumos(t2, "0.1.10", 7, ram=150)
    assert resumen_consumo(t2.directorio, AHORA, back=None)["regresion"] is None


def test_ignora_eventos_de_hace_mas_de_30_dias(tmp_path):
    t = _tele(tmp_path)
    _consumos(t, "0.0.1", 7, ram=500, dias_atras=40)
    assert resumen_consumo(t.directorio, AHORA, back=None)["versiones"] == []


def test_endpoint_sin_sesion_401(client):
    assert client.get("/api/sistema/consumo").status_code == 401


def test_endpoint_devuelve_back_medido_y_app_vacia(authed):
    r = authed.get("/api/sistema/consumo", headers=ORIGIN)
    assert r.status_code == 200
    j = r.json()
    assert j["app"] is None and j["versiones"] == []
    assert j["back"]["ram_mb"] > 0


def test_endpoint_deja_un_aviso_en_el_registro_una_sola_vez_por_regresion(authed, app, caplog):
    ahora = datetime.now().astimezone()
    t = app.state.telemetria
    for i in range(7):
        t.anotar("consumo", fuente="windows", ts=(ahora - timedelta(hours=2, minutes=i)).isoformat(timespec="seconds"),
                 cpu_pm=10, ram_mb=100, webview_mb=50, procesos=3, version="0.1.9")
        t.anotar("consumo", fuente="windows", ts=(ahora - timedelta(minutes=i + 1)).isoformat(timespec="seconds"),
                 cpu_pm=10, ram_mb=170, webview_mb=50, procesos=3, version="0.1.10")
    with caplog.at_level("WARNING", logger="orquestador.consumo"):
        authed.get("/api/sistema/consumo", headers=ORIGIN)
        authed.get("/api/sistema/consumo", headers=ORIGIN)
    avisos = [r.getMessage() for r in caplog.records if r.name == "orquestador.consumo"]
    assert len(avisos) == 1 and "0.1.10" in avisos[0] and "0.1.9" in avisos[0] and "ram_mb" in avisos[0]


def test_endpoint_lee_eventos_de_la_app(authed, app):
    ahora = datetime.now().astimezone()
    ts = (ahora - timedelta(minutes=5)).isoformat(timespec="seconds")
    app.state.telemetria.anotar("consumo", fuente="windows", ts=ts, cpu_pm=8, ram_mb=95, webview_mb=60,
                                procesos=3, version="0.2.0")
    j = authed.get("/api/sistema/consumo", headers=ORIGIN).json()
    assert j["app"]["ram_mb"] == 95 and j["app"]["version"] == "0.2.0"
    json.dumps(j)
