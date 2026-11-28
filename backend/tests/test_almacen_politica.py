"""Politica unica ante un archivo de data/ roto: se aparta como .roto-*, el store arranca vacio y queda un warning."""
import logging
from datetime import datetime

import pytest

from orquestador.almacen import leer_json  # noqa: F401  (la politica vive ahi)

ROTO = "{ esto no es json"


def _uso(d):
    from orquestador.uso import UsoStore
    return "uso.json", lambda: UsoStore(d).days == {}


def _avisos(d):
    from orquestador.avisos import AvisosStore
    return "avisos.json", lambda: AvisosStore(d).items == []


def _mudanza(d):
    from orquestador.mudanza import MudanzaStore
    return "mudanza.json", lambda: MudanzaStore(d / "mudanza.json")._items == []


def _push(d):
    from orquestador.push import PushStore
    return "push.json", lambda: PushStore(d).subs == []


def _vapid(d):
    from orquestador.push import VapidKeys
    return "vapid.json", lambda: bool(VapidKeys(d).public)


def _limpieza(d):
    from orquestador.limpieza import LimpiezaService
    svc = LimpiezaService(None, None, lambda: set(), [], d)
    return "limpieza-visto.json", lambda: svc._load() == {}


def _worktrees(d):
    from orquestador.nueva_tarea import Worktrees
    return "nueva-tarea-worktrees.json", lambda: Worktrees(d).todas() == []


def _confianza(d):
    from orquestador.preparar_copia import ConfianzaPreparar
    return "preparar-confianza.json", lambda: ConfianzaPreparar(d)._repos() == {}


def _cursor(d):
    from orquestador.cursor_runner import CursorRunner
    (d / "cursor").mkdir()
    return "cursor/trabajadores.json", lambda: CursorRunner(d, None, lambda: [], spawn=lambda c: None)._items == {}


def _mrs(d):
    from orquestador.mrs import MrsService
    return "mrs-estado.json", lambda: MrsService(d, repos_fijos=lambda: []).estado["fallados"] == []


def _uso_claude(d):
    from orquestador.uso_claude import ClaudeUso
    return "uso-claude.json", lambda: ClaudeUso(d / "proyectos", d).files == {}


def _cierre_dia(d):
    from orquestador.cierre_dia import CierreDiaAviso
    return "cierre-dia.json", lambda: CierreDiaAviso(d, lambda: "17:30", lambda: [0], None)._ultimo() == ""


def _horas(d):
    from orquestador.piezas.horas.aviso import HorasAviso
    return "horas-aviso.json", lambda: HorasAviso(d, lambda: "17:30", lambda: [0], None, None)._ultimo() == ""


def _semanal(d):
    from orquestador.telemetria_resumen import ResumenSemanal
    return "resumen-semanal.json", lambda: ResumenSemanal(d, lambda: "17:30", lambda: [0], None)._ultima() == ""


def _propuestas(d):
    from orquestador.telemetria_resumen import PropuestasStore
    return "propuestas.json", lambda: PropuestasStore(d / "propuestas.json", datetime.now).cargar() == {}


def _programadas(d):
    from orquestador.programadas import Programadas
    return "programadas.json", lambda: Programadas(
        d, lanzar_claude=None, cursor_runner=lambda: None, plan_cwds=lambda: [], sesion_abierta=lambda s: False,
        emit=lambda *a: None)._estado["programas"] == []


def _despertadores(d):
    from orquestador.despertadores import Despertadores
    return "despertadores.json", lambda: Despertadores(
        d, mandar=None, estado_de=lambda p: None)._items == []


FABRICAS = [_uso, _avisos, _mudanza, _push, _vapid, _limpieza, _worktrees, _confianza, _cursor, _mrs,
            _uso_claude, _cierre_dia, _horas, _semanal, _propuestas, _programadas, _despertadores]


@pytest.mark.parametrize("fabrica", FABRICAS, ids=lambda f: f.__name__.lstrip("_"))
def test_archivo_roto_se_aparta_y_el_store_arranca_vacio(tmp_path, caplog, fabrica):
    nombre, vacio = fabrica(tmp_path)
    archivo = tmp_path / nombre
    archivo.write_text(ROTO, encoding="utf-8")
    with caplog.at_level(logging.WARNING):
        assert vacio()
    rotos = list(archivo.parent.glob(f"{archivo.name}.roto-*"))
    assert len(rotos) == 1, "el archivo roto debe quedar apartado como .roto-*"
    assert rotos[0].read_text(encoding="utf-8") == ROTO
    assert not archivo.exists() or archivo.read_text(encoding="utf-8") != ROTO
    assert rotos[0].name in caplog.text


@pytest.mark.parametrize("fabrica", [_uso, _avisos, _mudanza, _push, _worktrees, _confianza, _mrs, _uso_claude,
                                     _cierre_dia, _semanal, _propuestas, _programadas, _despertadores],
                         ids=lambda f: f.__name__.lstrip("_"))
def test_tipo_de_nivel_superior_equivocado_se_aparta(tmp_path, fabrica):
    nombre, vacio = fabrica(tmp_path)
    archivo = tmp_path / nombre
    wrong = "{}" if nombre in ("mudanza.json",) else "[1, 2]"
    archivo.write_text(wrong, encoding="utf-8")
    assert vacio()
    assert list(archivo.parent.glob(f"{archivo.name}.roto-*"))
