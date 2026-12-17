"""Tarea sin ticket pedida por una sesión (marca `accion:"tarea"` y MCP `colmena_tarea`): siempre con tarjeta."""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from orquestador.colmena_pestana import pedido_desde_comando_bash, pedido_desde_dict
from orquestador.pedidos_pestana import PedidosPestanaStore
from orquestador.pedidos_sesion import PedidosSesion
from orquestador.dominio import TraspasoError

PANE, SID, NOMBRE = "w1:p1", "s-uno", "Uno"


class _Push:
    def __init__(self):
        self.enviados = []

    async def dispatch_pestana(self, pedido_id, titulo, cuerpo, session_id="", pane_id=""):
        self.enviados.append((titulo, cuerpo))
        return 1


def _armar(tmp_path: Path, cabeza=None):
    store = PedidosPestanaStore()
    push = _Push()
    tareas = []
    ps = PedidosSesion(store, lambda: {}, SimpleNamespace(plan_cwds=[str(tmp_path)]), push, tareas.append,
                       cierres=None, cabeza_de_pane=cabeza)
    return ps, store, push, tareas


def _correr(tareas):
    async def todas():
        await asyncio.gather(*tareas)

    asyncio.run(todas())
    tareas.clear()


def _marca(data):
    return pedido_desde_comando_bash(f"echo '[colmena-pestana] {json.dumps(data)}'")


def test_pedido_desde_dict_normaliza_la_tarea(tmp_path):
    p = pedido_desde_dict({"accion": "tarea", "carpeta": f" {tmp_path} ", "mensaje": "hacé\n x  y", "nombre": " Aux ",
                           "base": "mi_rama"})
    assert p == {"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "hacé x y", "nombre": "Aux",
                 "base": "mi_rama"}
    assert pedido_desde_dict({"accion": "tarea", "carpeta": "/x", "mensaje": "m"})["base"] == "defecto"


@pytest.mark.parametrize("malo", [
    {"carpeta": "/x"},
    {"carpeta": "/x", "mensaje": "  "},
    {"carpeta": "/x", "mensaje": "x" * 3501},
    {"carpeta": "/x", "mensaje": "m", "base": "--upload-pack=x"},
    {"carpeta": "/x", "mensaje": "m", "base": 3},
    {"carpeta": "", "mensaje": "m"},
    {"carpeta": "/x", "mensaje": "m", "nombre": "n" * 200},
])
def test_pedido_desde_dict_rechaza_lo_invalido(malo):
    assert pedido_desde_dict({"accion": "tarea", **malo}) is None


def test_tarea_libre_defecto_crea_pedido_con_rama_y_sin_ticket(tmp_path):
    ps, store, push, tareas = _armar(tmp_path)
    item, motivo = ps.tarea_libre(pedido_desde_dict({"accion": "tarea", "carpeta": str(tmp_path),
                                                      "mensaje": "ordená el módulo"}), PANE, SID, NOMBRE, via="mcp")
    _correr(tareas)
    assert motivo is None and item["accion"] == "tarea" and item["mensaje"] == "ordená el módulo"
    assert item["tarea"]["base"] == "defecto" and item["tarea"]["rama"].startswith("feature/ordena-el-modulo")
    assert "ticket" not in item["tarea"] or item["tarea"]["ticket"] is None
    assert item["estado"] == "pendiente" and push.enviados[0][0] == "Pedido de abeja Claude"


def test_tarea_libre_mi_rama_muestra_rama_nueva_y_origen(tmp_path):
    ps, store, _, tareas = _armar(tmp_path, cabeza=lambda pane, carpeta: {"head": "a" * 40, "rama": "feature/o",
                                                                           "nombre": "Sesión Uno"})
    item, motivo = ps.tarea_libre(pedido_desde_dict({"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "probá x",
                                                      "base": "mi_rama"}), PANE, SID, NOMBRE)
    _correr(tareas)
    assert motivo is None
    assert item["tarea"]["base"] == "mi_rama" and item["tarea"]["rama"].startswith("copia/proba-x-")
    assert item["tarea"]["origen_rama"] == "feature/o" and item["tarea"]["origen_nombre"] == "Sesión Uno"


def test_tarea_libre_mi_rama_sin_rama_de_origen_se_descarta(tmp_path):
    def sin_rama(pane, carpeta):
        raise TraspasoError(400, "no está en una rama")

    ps, store, _, _ = _armar(tmp_path, cabeza=sin_rama)
    p = pedido_desde_dict({"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "m", "base": "mi_rama"})
    assert ps.tarea_libre(p, PANE, SID, NOMBRE, via="mcp") == (None, "sesion_sin_rama")
    assert [d["motivo"] for d in store.descartes_de(SID)] == ["sesion_sin_rama"]
    ps2, _, _, _ = _armar(tmp_path)
    assert ps2.tarea_libre(p, PANE, SID, NOMBRE)[1] == "sesion_sin_rama"


def test_tarea_libre_carpeta_no_permitida(tmp_path):
    ps, store, _, _ = _armar(tmp_path)
    assert ps.tarea_libre({"accion": "tarea", "carpeta": "/no/existe", "mensaje": "m", "base": "defecto"},
                          PANE, SID, NOMBRE)[1] == "carpeta_no_permitida"


def test_tarea_libre_en_el_repo_de_colmena_se_crea_marcada_y_avisa():
    from orquestador import config

    ps, store, push, tareas = _armar(Path(config.REPO_ROOT))
    item, motivo = ps.tarea_libre({"accion": "tarea", "carpeta": str(config.REPO_ROOT), "mensaje": "m",
                                   "base": "defecto"}, PANE, SID, NOMBRE)
    _correr(tareas)
    assert motivo is None and item["colmena"] is True
    assert store.listar_pendientes()[0]["colmena"] is True
    titulo, _ = push.enviados[0]
    assert titulo.startswith("⚠ Toca Colmena: ")


def test_tarea_libre_fuera_de_colmena_no_lleva_marca(tmp_path):
    ps, _, push, tareas = _armar(tmp_path)
    item, _ = ps.tarea_libre({"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "m", "base": "defecto"},
                             PANE, SID, NOMBRE)
    _correr(tareas)
    assert "colmena" not in item and "Colmena" not in push.enviados[0][0]


def test_marca_y_mcp_crean_el_mismo_item(tmp_path):
    data = {"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "brief", "nombre": "Aux"}
    ps_m, store_m, _, t_m = _armar(tmp_path)
    ps_m.desde_marca(_marca(data), PANE, SID, NOMBRE)
    _correr(t_m)
    ps_c, store_c, _, t_c = _armar(tmp_path)
    item_c, _ = asyncio.run(ps_c.desde_mcp(pedido_desde_dict(data), PANE, SID, NOMBRE))
    _correr(t_c)
    (item_m,) = store_m._items.values()
    quitar = lambda i: {k: v for k, v in i.items() if k not in ("id", "ts", "vence", "via", "origen")}
    assert quitar(item_m)["tarea"]["rama"].split("-")[:2] == quitar(item_c)["tarea"]["rama"].split("-")[:2]
    assert item_m["accion"] == item_c["accion"] == "tarea" and item_m["nombre"] == item_c["nombre"] == "Aux"
    assert item_m["tarea"] == item_c["tarea"]


def test_tarea_libre_valida_el_texto_compuesto_al_pedir(tmp_path):
    from orquestador.mensaje import MAX_TEXT
    from orquestador.nueva_tarea import SUFIJO_MAX, mensaje_copia

    cab = lambda pane, carpeta: {"head": "a" * 40, "rama": "feature/" + "x" * 70, "nombre": "N" * 80}
    ps, store, _, tareas = _armar(tmp_path, cabeza=cab)
    p = pedido_desde_dict({"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "y" * 3490, "base": "mi_rama"})
    assert ps.tarea_libre(p, PANE, SID, NOMBRE) == (None, "tarea_larga")
    assert [d["motivo"] for d in store.descartes_de(SID)] == ["tarea_larga"]
    # Lo que entra al pedir entra al aprobar, con el peor sufijo de dependencias.
    ps2, _, _, tareas2 = _armar(tmp_path, cabeza=cab)
    item, motivo = ps2.tarea_libre(pedido_desde_dict(
        {"accion": "tarea", "carpeta": str(tmp_path), "mensaje": "y" * 3000, "base": "mi_rama"}), PANE, SID, NOMBRE)
    assert motivo is None
    _correr(tareas2)
    t = item["tarea"]
    armado = mensaje_copia(t["rama"], t["origen_nombre"], t["origen_rama"], item["mensaje"], "z" * SUFIJO_MAX,
                           ajena=True)
    assert len(armado) <= MAX_TEXT
