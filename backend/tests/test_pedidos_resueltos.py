from orquestador.pedidos_resueltos import MAX_RESUELTOS, VIDA_S, PedidosResueltos

ORIGEN = {"session_id": "s1", "pane_id": "w1:p1", "nombre": "Uno"}


class Reloj:
    def __init__(self):
        self.t = 1_800_000_000.0

    def __call__(self):
        return self.t


def _armar(tmp_path):
    r = Reloj()
    cambios: list[str] = []
    res = PedidosResueltos(tmp_path, wall=r)
    res.on_change(lambda pid, estado: cambios.append(pid))
    return res, r, cambios


def _item(pid="p1", **extra):
    return {"id": pid, "accion": "tarea", "nombre": "Tarea X", "carpeta": "/x", "origen": ORIGEN, **extra}


def test_registra_abierto_y_rechazado_y_emite(tmp_path):
    res, _, cambios = _armar(tmp_path)
    res.al_final(_item("a"), ORIGEN, "abierto")
    res.al_final(_item("b"), ORIGEN, "rechazado")
    lista = res.listar()
    assert [(x["id"], x["estado"]) for x in lista] == [("b", "rechazada"), ("a", "lanzada")]
    assert lista[1]["titulo"] == "Tarea X" and lista[1]["accion"] == "tarea"
    assert lista[1]["origen"] == {"session_id": "s1", "pane_id": "w1:p1"}
    assert cambios == ["a", "b"]


def test_ignora_vencidos_descartes_y_sin_item(tmp_path):
    res, _, cambios = _armar(tmp_path)
    res.al_final(_item(), ORIGEN, "vencido")
    res.al_final(None, ORIGEN, "descartado")
    assert res.listar() == [] and cambios == []


def test_completar_agrega_la_sesion_nueva_y_si_no_se_pego(tmp_path):
    res, _, cambios = _armar(tmp_path)
    res.al_final(_item("a"), ORIGEN, "abierto")
    res.completar("a", pane_id="w9:p2", pegado=False)
    x = res.listar()[0]
    assert x["pane_id"] == "w9:p2" and x["sin_pegar"] is True
    assert cambios == ["a", "a"]


def test_sobrevive_al_reinicio_y_tiene_tope_y_vida(tmp_path):
    res, reloj, _ = _armar(tmp_path)
    res.al_final(_item("viejo"), ORIGEN, "abierto")
    reloj.t += VIDA_S + 1
    for i in range(MAX_RESUELTOS + 5):
        res.al_final(_item(f"n{i}"), ORIGEN, "abierto")
    nuevo = PedidosResueltos(tmp_path, wall=reloj)
    ids = [x["id"] for x in nuevo.listar()]
    assert len(ids) == MAX_RESUELTOS and "viejo" not in ids and ids[0] == f"n{MAX_RESUELTOS + 4}"


def test_solo_guarda_acciones_que_lanzan_una_sesion(tmp_path):
    res, _, cambios = _armar(tmp_path)
    for accion in ("cerrar", "mensaje", "programada", "mr_sesion", "cursor"):
        res.al_final(_item(accion, accion=accion), ORIGEN, "abierto")
    assert res.listar() == [] and cambios == []
    res.al_final({"id": "ab", "carpeta": "/x", "origen": ORIGEN}, ORIGEN, "abierto")
    res.al_final(_item("t", accion="tarea"), ORIGEN, "rechazado")
    assert sorted(x["id"] for x in res.listar()) == ["ab", "t"]


def test_arranque_descarta_entradas_invalidas_sin_romper(tmp_path):
    import json

    r = Reloj()
    bueno = {"id": "ok", "accion": "tarea", "titulo": "T", "estado": "lanzada",
             "origen": {"session_id": "s", "pane_id": "p"}, "ts": r.t}
    malos = [{**bueno, "id": "ts-texto", "ts": "ayer"}, {**bueno, "id": "estado", "estado": "rara"},
             {**bueno, "id": "origen", "origen": "x"}, {**bueno, "id": 5}, "basura", {**bueno, "id": "ts-bool", "ts": True}]
    (tmp_path / "pedidos_resueltos.json").write_text(json.dumps({"v": 1, "items": [bueno, *malos]}))
    res = PedidosResueltos(tmp_path, wall=r)
    assert [x["id"] for x in res.listar()] == ["ok"]


def test_descartar_lo_quita_persiste_y_emite(tmp_path):
    res, r, cambios = _armar(tmp_path)
    res.al_final(_item("a"), ORIGEN, "abierto")
    cambios.clear()
    assert res.descartar("a") is True and res.descartar("a") is False
    assert res.listar() == [] and cambios == ["a"]
    assert PedidosResueltos(tmp_path, wall=r).listar() == []
