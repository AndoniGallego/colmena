import json
from datetime import datetime, timedelta, timezone

from orquestador import foto_reinicio as fr
from orquestador.despertadores import Despertadores

AHORA = datetime(2026, 12, 11, 15, 0, tzinfo=timezone.utc)
SPIN = "⠋ editando"


def ses(sid, nombre="S", espacio="e1", titulo=SPIN, programa="claude", estado="idle", claude="cid", cwd="/x", fp=None):
    return {"id": sid, "espacio_id": espacio, "nombre": nombre, "programa": programa, "estado": estado,
            "claude_session_id": claude, "cwd": cwd, "cwd_primer_plano": fp, "titulo": titulo}


def tablero(*sesiones):
    return {"espacios": [{"id": "e1", "nombre": "Trabajo"}, {"id": "e2", "nombre": "Colmena"}],
            "sesiones": list(sesiones)}


def nunca_interna(cwd):
    return False


def test_solo_claude_con_spinner_y_session_id():
    t = tablero(ses("g1:p2", "A"), ses("g1:p3", "B", titulo="quieto"), ses("g1:p4", "C", programa="shell"),
                ses("g1:p5", "D", claude=None), ses("g1:p6", "E", estado="terminada"),
                ses("g1:p7", "F", estado="perdida"))
    assert fr.sesiones_trabajando(t, [], nunca_interna) == [{"pane_id": "g1:p2", "nombre": "A"}]


def test_excluye_espacio_protegido_sin_importar_mayusculas():
    t = tablero(ses("g1:p2", "A", espacio="e2"), ses("g1:p3", "B"))
    assert fr.sesiones_trabajando(t, [" colmena "], nunca_interna) == [{"pane_id": "g1:p3", "nombre": "B"}]


def test_excluye_carpetas_internas():
    t = tablero(ses("g1:p2", "Copiloto", cwd="/int"), ses("g1:p3", "Guia", fp="/int"), ses("g1:p4", "B"))
    assert fr.sesiones_trabajando(t, [], lambda c: c == "/int") == [{"pane_id": "g1:p4", "nombre": "B"}]


def mundo(tmp_path):
    mandados = []

    async def mandar(p, t, i):
        mandados.append((p, t, i))

    d = Despertadores(tmp_path, mandar=mandar, estado_de=lambda p: "idle", ahora=lambda: AHORA)
    return d


def test_consumir_crea_un_despertador_por_sesion_y_borra_la_foto(tmp_path):
    d = mundo(tmp_path)
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}, {"pane_id": "g1:p3", "nombre": "B"}], AHORA)
    assert fr.consumir(tmp_path, d, AHORA + timedelta(seconds=30)) == 2
    items = d._items
    assert len(items) == 2
    assert items[0]["disparo"] == {"tipo": "en", "minutos": 1}
    assert items[0]["texto"] == fr.TEXTO
    assert items[0]["ident"] == f"reinicio-g1_p2-{int(AHORA.timestamp())}"
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_consumir_dos_veces_no_duplica(tmp_path):
    d = mundo(tmp_path)
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}], AHORA)
    fr.consumir(tmp_path, d, AHORA)
    assert fr.consumir(tmp_path, d, AHORA) == 0
    assert len(d._items) == 1


def test_foto_vieja_futura_o_rota_se_borra_sin_despertar(tmp_path):
    d = mundo(tmp_path)
    arch = tmp_path / fr.ARCHIVO
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}], AHORA)
    assert fr.consumir(tmp_path, d, AHORA + timedelta(seconds=fr.MAX_EDAD_S + 1)) == 0
    assert not arch.exists()
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}], AHORA + timedelta(hours=1))
    assert fr.consumir(tmp_path, d, AHORA) == 0
    assert not arch.exists()
    arch.write_text("{no es json")
    assert fr.consumir(tmp_path, d, AHORA) == 0
    assert not arch.exists()
    assert d._items == []


def test_un_rechazo_no_corta_el_resto(tmp_path):
    d = mundo(tmp_path)
    fr.guardar(tmp_path, [{"pane_id": "pane malo!", "nombre": "X"}, {"pane_id": "g1:p3", "nombre": "B"}], AHORA)
    assert fr.consumir(tmp_path, d, AHORA) == 1
    assert [i["destino"]["pane_id"] for i in d._items] == ["g1:p3"]
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_sin_foto_no_hace_nada(tmp_path):
    assert fr.consumir(tmp_path, mundo(tmp_path), AHORA) == 0


def test_foto_reciente(tmp_path):
    assert not fr.foto_reciente(tmp_path, AHORA)
    fr.guardar(tmp_path, [], AHORA)
    assert fr.foto_reciente(tmp_path, AHORA + timedelta(seconds=60))
    assert not fr.foto_reciente(tmp_path, AHORA + timedelta(seconds=fr.MAX_EDAD_S + 1))
    assert json.loads((tmp_path / fr.ARCHIVO).read_text())["v"] == 1


def test_con_el_fondo_apagado_la_app_no_consume_la_foto(app, tmp_path):
    from conftest import ORIGIN, PIN
    from fastapi.testclient import TestClient

    fr.guardar(tmp_path, [{"pane_id": "w1:p1", "nombre": "Uno"}], datetime.now().astimezone())
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        assert c.get("/api/despertadores").json()["items"] == []
    assert (tmp_path / fr.ARCHIVO).exists()


def test_al_arrancar_la_app_consume_la_foto(app, tmp_path, monkeypatch):
    from conftest import ORIGIN, PIN
    from fastapi.testclient import TestClient

    from orquestador import ciclo_vida

    monkeypatch.setattr(ciclo_vida, "_despertadores_habilitado", lambda: True)

    fr.guardar(tmp_path, [{"pane_id": "w1:p1", "nombre": "Uno"}], datetime.now().astimezone())
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("127.0.0.1", 5000)) as c:
        assert c.post("/api/login", json={"pin": PIN}).status_code == 200
        items = c.get("/api/despertadores").json()["items"]
    assert [i["destino"]["pane_id"] for i in items] == ["w1:p1"]
    assert items[0]["texto"] == fr.TEXTO
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_con_fondo_entra_aunque_el_titulo_este_quieto():
    t = tablero(ses("g1:p2", "A", titulo="✳ quieta"), ses("g1:p3", "B", titulo="✳ otra"),
                ses("g1:p4", "C", titulo="✳ x", programa="shell"), ses("g1:p5", "D", titulo="✳ y", espacio="e2"))
    out = fr.sesiones_trabajando(t, ["colmena"], nunca_interna, con_fondo={"g1:p2", "g1:p4", "g1:p5"})
    assert out == [{"pane_id": "g1:p2", "nombre": "A"}]


def test_consumir_pasa_la_hora_de_la_foto_al_despertador(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "g1:p3", "nombre": "B"}], AHORA)
    d = mundo(tmp_path)
    assert fr.consumir(tmp_path, d, AHORA) == 1
    assert d._items[0]["cancelar_si_actividad_desde"] == int(AHORA.timestamp())


def test_cada_sesion_conserva_la_creada_de_la_foto_donde_entro(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}], AHORA)
    previas = fr.sesiones_pendientes(tmp_path, AHORA + timedelta(minutes=2))
    nueva = AHORA + timedelta(minutes=2)
    fr.guardar(tmp_path, fr.unir(previas, [{"pane_id": "g1:p2", "nombre": "A"}, {"pane_id": "g1:p3", "nombre": "B"}]),
               nueva)
    d = mundo(tmp_path)
    assert fr.consumir(tmp_path, d, nueva) == 2
    por_ident = {it["ident"]: it["cancelar_si_actividad_desde"] for it in d._items}
    assert por_ident == {f"reinicio-g1_p2-{int(AHORA.timestamp())}": int(AHORA.timestamp()),
                         f"reinicio-g1_p3-{int(nueva.timestamp())}": int(nueva.timestamp())}


def test_consumir_dos_fotos_con_la_misma_sesion_no_duplica_el_despertador(tmp_path):
    d = mundo(tmp_path)
    fr.guardar(tmp_path, [{"pane_id": "g1:p2", "nombre": "A"}], AHORA)
    previas = fr.sesiones_pendientes(tmp_path, AHORA)
    assert fr.consumir(tmp_path, d, AHORA) == 1
    nueva = AHORA + timedelta(minutes=1)
    fr.guardar(tmp_path, fr.unir(previas, [{"pane_id": "g1:p2", "nombre": "A"}]), nueva)
    fr.consumir(tmp_path, d, nueva)
    assert len(d._items) == 1


def test_entrada_sin_creada_usa_la_de_la_foto(tmp_path):
    (tmp_path / fr.ARCHIVO).write_text(json.dumps(
        {"v": 1, "creada": int(AHORA.timestamp()), "sesiones": [{"pane_id": "g1:p2", "nombre": "A"}]}))
    assert fr.sesiones_pendientes(tmp_path, AHORA)[0]["creada"] == int(AHORA.timestamp())
    d = mundo(tmp_path)
    assert fr.consumir(tmp_path, d, AHORA) == 1
    assert d._items[0]["ident"] == f"reinicio-g1_p2-{int(AHORA.timestamp())}"
