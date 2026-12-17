import asyncio
import logging
from datetime import datetime, timezone

from orquestador.consumo import (VigilanteBack, agregar_muestra, debe_reportar, regresion_ventana,
                                 resumir_ventana)

AHORA = datetime(2026, 11, 28, 12, 0, tzinfo=timezone.utc)


def test_agregar_muestra_acota_la_ventana():
    v = []
    for i in range(12):
        v = agregar_muestra(v, {"cpu_pm": i, "ram_mb": 100}, tam=10)
    assert len(v) == 10 and v[0]["cpu_pm"] == 2 and v[-1]["cpu_pm"] == 11


def test_agregar_muestra_no_muta_la_entrada():
    v = [{"cpu_pm": 1, "ram_mb": 1}]
    agregar_muestra(v, {"cpu_pm": 2, "ram_mb": 2})
    assert len(v) == 1


def test_resumir_ventana_mediana_y_maximo():
    v = [{"cpu_pm": c, "ram_mb": r} for c, r in [(10, 100), (30, 120), (20, 110), (40, 90)]]
    r = resumir_ventana(v)
    assert r == {"muestras": 4, "cpu_pm_mediana": 25, "cpu_pm_max": 40, "ram_mb_mediana": 105, "ram_mb_max": 120}


def test_resumir_ventana_vacia_es_none():
    assert resumir_ventana([]) is None


def test_debe_reportar_cada_diez():
    assert not debe_reportar(9) and debe_reportar(10) and debe_reportar(11)


def test_regresion_ventana_1_5_veces():
    ant = {"cpu_pm_mediana": 10, "ram_mb_mediana": 100}
    assert regresion_ventana(ant, {"cpu_pm_mediana": 10, "ram_mb_mediana": 251})["metrica"] == "ram_mb"
    assert regresion_ventana(ant, {"cpu_pm_mediana": 10, "ram_mb_mediana": 150}) is None
    assert regresion_ventana(None, {"cpu_pm_mediana": 99, "ram_mb_mediana": 999}) is None
    assert regresion_ventana({"cpu_pm_mediana": 0, "ram_mb_mediana": 100},
                             {"cpu_pm_mediana": 50, "ram_mb_mediana": 100}) is None


class Medidor:
    def __init__(self, ram):
        self.ram = iter(ram)

    def medir(self):
        return {"cpu_pm": 5, "ram_mb": next(self.ram)}


def test_vigilante_reporta_a_la_decima_muestra(caplog):
    v = VigilanteBack(Medidor([100] * 10), wall=lambda: AHORA)
    with caplog.at_level(logging.INFO, logger="orquestador.consumo"):
        for _ in range(9):
            v.tomar_muestra()
        assert v.ultimo is None and not caplog.records
        v.tomar_muestra()
    assert v.ultimo["ram_mb_mediana"] == 100 and v.ultimo["ts"] == AHORA.isoformat(timespec="seconds")
    assert len(caplog.records) == 1 and "mediana" in caplog.records[0].getMessage()


def test_vigilante_avisa_regresion_entre_ventanas(caplog):
    v = VigilanteBack(Medidor([100] * 30 + [400] * 10), wall=lambda: AHORA)
    with caplog.at_level(logging.INFO, logger="orquestador.consumo"):
        for _ in range(40):
            v.tomar_muestra()
    avisos = [r for r in caplog.records if r.levelno == logging.WARNING]
    assert len(avisos) == 1 and "1,5" in avisos[0].getMessage()


def test_regresion_ignora_saltos_chicos_en_valores_absolutos():
    # Medido en el uso real: 160 -> 250 MB y 1 -> 4 por mil eran ruido, no regresiones.
    assert regresion_ventana({"cpu_pm_mediana": 1, "ram_mb_mediana": 160},
                             {"cpu_pm_mediana": 4, "ram_mb_mediana": 250}) is None
    assert regresion_ventana({"cpu_pm_mediana": 1, "ram_mb_mediana": 160},
                             {"cpu_pm_mediana": 1, "ram_mb_mediana": 400})["metrica"] == "ram_mb"


def test_vigilante_no_avisa_durante_el_calentamiento_del_proceso(caplog):
    # Tras cada reinicio la memoria sube sola; pasaban 238 avisos en 30 días.
    v = VigilanteBack(Medidor([100] * 10 + [400] * 10), wall=lambda: AHORA)
    with caplog.at_level(logging.INFO, logger="orquestador.consumo"):
        for _ in range(20):
            v.tomar_muestra()
    assert not [r for r in caplog.records if r.levelno == logging.WARNING]


def test_vigilante_ignora_medida_fallida():
    class Roto:
        def medir(self):
            return None
    v = VigilanteBack(Roto(), wall=lambda: AHORA)
    v.tomar_muestra()
    assert v.ultimo is None


def test_bucle_toma_una_muestra_por_espera_sin_dormir_de_verdad():
    v = VigilanteBack(Medidor([100] * 3), wall=lambda: AHORA)
    esperas = []

    async def dormir(s):
        esperas.append(s)
        if len(esperas) == 3:
            raise asyncio.CancelledError

    async def corre():
        try:
            await v.bucle(dormir=dormir)
        except asyncio.CancelledError:
            pass
    asyncio.run(corre())
    assert esperas == [60, 60, 60] and len(v.ventana) == 2


def test_endpoint_devuelve_ultimo_resumen_del_back(authed, app):
    v = app.state.vigilante_back
    for _ in range(10):
        v.tomar_muestra()
    r = authed.get("/api/sistema/consumo").json()
    assert r["back"]["ventana"]["muestras"] == 10
    assert "cpu_pm" in r["back"] and "ram_mb" in r["back"]
