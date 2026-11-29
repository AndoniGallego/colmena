"""Papelera de descartes: nombres, ids válidos, vencimiento y guardado en disco."""
import json

import pytest

from orquestador import papelera_git as pg

DIA = 86400
MB = 1024 * 1024


def test_nombre_entrada_y_id_valido():
    eid = pg.nombre_entrada(1_700_000_000.7, "abcdef012345")
    assert eid == "1700000000-abcdef012345"
    assert pg.id_valido(eid)


@pytest.mark.parametrize("eid", ["", "..", "../x", "a/b", "1700000000-abcdef01234/", "1700000000-ABCDEF012345",
                                 "1700000000-abcdef012345.json", "x" * 200, "1700000000-abcdef012345\n",
                                 "-1700000000-abcdef012345"])
def test_ids_maliciosos(eid):
    assert not pg.id_valido(eid)


def test_vencidas_por_edad():
    ahora = 100 * DIA
    entradas = [{"id": "a", "ts": ahora - 8 * DIA, "bytes": 10}, {"id": "b", "ts": ahora - 6 * DIA, "bytes": 10}]
    assert pg.vencidas(entradas, ahora) == ["a"]


def test_vencidas_por_tamano_saca_las_mas_viejas_de_mas_de_un_dia():
    ahora = 100 * DIA
    entradas = [{"id": "vieja", "ts": ahora - 3 * DIA, "bytes": 30 * MB},
                {"id": "media", "ts": ahora - 2 * DIA, "bytes": 15 * MB},
                {"id": "nueva", "ts": ahora - 1, "bytes": 10 * MB}]
    assert pg.vencidas(entradas, ahora) == ["vieja"]
    sola = [{"id": "enorme", "ts": ahora - 3 * DIA, "bytes": 80 * MB}]
    assert pg.vencidas(sola, ahora) == ["enorme"]


def test_vencidas_nunca_purga_por_tamano_lo_de_menos_de_24h():
    ahora = 100 * DIA
    entradas = [{"id": "uno", "ts": ahora - 3, "bytes": 19 * MB}, {"id": "dos", "ts": ahora - 2, "bytes": 19 * MB},
                {"id": "tres", "ts": ahora - 1, "bytes": 19 * MB},
                {"id": "ayer", "ts": ahora - DIA - 5, "bytes": 1 * MB}]
    assert pg.vencidas(entradas, ahora) == ["ayer"]
    entradas.pop()
    assert pg.vencidas(entradas, ahora) == []


def test_vencidas_vacia():
    assert pg.vencidas([], 0) == []


def test_guardar_listar_leer_y_borrar(tmp_path):
    p = pg.Papelera(tmp_path / "papelera", reloj=lambda: 1_700_000_000.0)
    eid = p.guardar("/repo", {"rama": "x", "sid": "s", "items": [{"path": "a.txt", "hunks": None}]}, b"parche\xe9")
    carpeta = p.carpeta("/repo")
    assert (carpeta / f"{eid}.patch").read_bytes() == b"parche\xe9"
    meta = json.loads((carpeta / f"{eid}.json").read_text())
    assert meta["repo"] == "/repo" and meta["rama"] == "x" and meta["id"] == eid
    assert [e["id"] for e in p.listar("/repo")] == [eid]
    assert p.listar("/otro") == []
    assert p.leer("/repo", eid)["parche"] == b"parche\xe9"
    p.borrar("/repo", eid)
    assert p.listar("/repo") == [] and not list(carpeta.iterdir())


def test_leer_id_malicioso_o_ajeno(tmp_path):
    p = pg.Papelera(tmp_path / "papelera")
    with pytest.raises(pg.IdInvalido):
        p.leer("/repo", "../../etc")
    assert p.leer("/repo", "1700000000-abcdef012345") is None


def test_guardar_falla_sin_dejar_restos(tmp_path):
    raiz = tmp_path / "papelera"
    raiz.write_text("no soy carpeta")
    p = pg.Papelera(raiz)
    with pytest.raises(OSError):
        p.guardar("/repo", {}, b"x")
    assert raiz.read_text() == "no soy carpeta"


def test_limpiar_devuelve_lo_purgado_y_listar_no_borra(tmp_path):
    reloj = [1_700_000_000.0]
    p = pg.Papelera(tmp_path / "papelera", reloj=lambda: reloj[0])
    vieja = p.guardar("/repo", {"rutas": ["a.txt"]}, b"v")
    reloj[0] += 8 * DIA
    nueva = p.guardar("/repo", {}, b"n")
    assert {e["id"] for e in p.listar("/repo")} == {vieja, nueva}
    purgadas = p.limpiar("/repo")
    assert [(e["id"], e["rutas"]) for e in purgadas] == [(vieja, ["a.txt"])]
    assert [e["id"] for e in p.listar("/repo")] == [nueva]
    assert not (p.carpeta("/repo") / f"{vieja}.patch").exists()


def test_guardar_no_purga_por_su_cuenta(tmp_path):
    reloj = [1_700_000_000.0]
    p = pg.Papelera(tmp_path / "papelera", reloj=lambda: reloj[0])
    vieja = p.guardar("/repo", {}, b"v")
    reloj[0] += 8 * DIA
    p.guardar("/repo", {}, b"n")
    assert (p.carpeta("/repo") / f"{vieja}.patch").exists()


def test_guardar_con_id_repetido_no_toca_la_entrada_ajena(tmp_path, monkeypatch):
    p = pg.Papelera(tmp_path / "papelera", reloj=lambda: 1_700_000_000.0)
    sufijos = iter(["abcdefabcdef", "abcdefabcdef", "012345012345"])
    monkeypatch.setattr(pg.secrets, "token_hex", lambda n: next(sufijos))
    e1 = p.guardar("/repo", {"rutas": ["x"]}, b"parche uno")
    (p.carpeta("/repo") / f"{e1}.d" / "0").write_bytes(b"archivo nuevo de la primera")
    e2 = p.guardar("/repo", {"rutas": ["y"]}, b"parche dos")
    assert e2 != e1
    assert p.leer("/repo", e1)["parche"] == b"parche uno"
    assert (p.carpeta("/repo") / f"{e1}.d" / "0").read_bytes() == b"archivo nuevo de la primera"
    assert p.leer("/repo", e2)["parche"] == b"parche dos"


def test_mover_afuera_no_pisa_un_archivo_que_aparecio(tmp_path):
    p = pg.Papelera(tmp_path / "papelera")
    eid = p.guardar("/repo", {}, b"")
    origen = tmp_path / "n.txt"
    origen.write_bytes(b"descartado")
    p.mover_adentro("/repo", eid, "0", origen)
    origen.write_bytes(b"de la sesion")
    with pytest.raises(FileExistsError):
        p.mover_afuera("/repo", eid, "0", origen)
    assert origen.read_bytes() == b"de la sesion"
    assert p.tiene("/repo", eid, "0")


def test_mover_y_devolver_un_archivo_nuevo(tmp_path):
    p = pg.Papelera(tmp_path / "papelera")
    eid = p.guardar("/repo", {"nuevos": [{"path": "n.txt", "archivo": "0"}]}, b"")
    origen = tmp_path / "n.txt"
    origen.write_bytes(b"nuevo\x00\xff")
    p.mover_adentro("/repo", eid, "0", origen)
    assert not origen.exists()
    assert p.listar("/repo")[0]["bytes"] >= 7
    p.mover_afuera("/repo", eid, "0", origen)
    assert origen.read_bytes() == b"nuevo\x00\xff"
