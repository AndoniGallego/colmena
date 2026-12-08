"""Trabajos de texto con IA elegible: stubs, sin binarios reales."""
import asyncio
import functools
import logging
from pathlib import Path

import pytest

from orquestador.claude_cli import CLAUDE_TIMEOUT, ClaudeTimeout
from orquestador.textos import Resultado, Textos, nota_respaldo


def sync(fn):
    @functools.wraps(fn)
    def envuelta(*a, **k):
        return asyncio.run(fn(*a, **k))
    return envuelta


def conf(ia, modelo=""):
    return type("C", (), {"de": staticmethod(lambda trabajo: (ia, modelo))})()


def eco(valor):
    async def claude(prompt):
        return valor
    return claude


async def prohibido_claude(prompt):
    raise AssertionError("no debía llamar a Claude")


async def prohibido(*a, **k):
    raise AssertionError("no debía correr un CLI")


class Corredor:
    def __init__(self, modo="ok", texto="ultimo"):
        self.modo, self.texto, self.argv, self.stdin, self.timeout, self.env, self.cwd = modo, texto, None, None, None, None, None

    async def __call__(self, argv, stdin, cwd, env, timeout):
        self.argv, self.stdin, self.cwd, self.env, self.timeout = argv, stdin, cwd, env, timeout
        self.cwds = getattr(self, "cwds", []) + [cwd]
        self.vacio_al_entrar = Path(cwd).is_dir() and not any(Path(cwd).iterdir())
        if self.modo == "timeout":
            raise ClaudeTimeout()
        if self.modo == "oserror":
            raise OSError("boom")
        if self.modo == "rc1":
            return 1, b"", b""
        if self.modo == "json_roto":
            return 0, b"no es json", b""
        if self.modo == "vacio":
            return 0, b"{}", b""
        salida = Path(argv[argv.index("--output-last-message") + 1]) if "--output-last-message" in argv else None
        if salida is not None:
            salida.write_text(self.texto)
        return 0, ('{"response": "' + self.texto + '"}').encode(), b""


@sync
async def test_con_claude_usa_el_camino_de_hoy(tmp_path):
    r = await Textos(conf("claude"), tmp_path, runner=prohibido).completar("mrs", "p", claude=eco("hola"))
    assert r == Resultado("hola", "claude")


@sync
async def test_codex_devuelve_su_texto_sin_tope(tmp_path):
    runner = Corredor(texto="ultimo")
    r = await Textos(conf("codex", "gpt-5"), tmp_path, buscar=lambda ia: "/b/codex",
                     runner=runner).completar("mrs", "p", claude=prohibido_claude)
    assert r == Resultado("ultimo", "codex")
    assert "--max-budget-usd" not in runner.argv and runner.timeout == CLAUDE_TIMEOUT == 180.0
    assert "gpt-5" in runner.argv and runner.stdin == b"p"
    assert not list(tmp_path.glob("*.txt"))


@pytest.mark.parametrize("ia", ["codex", "gemini"])
@sync
async def test_cada_llamada_corre_en_una_carpeta_nueva_vacia_y_se_borra(tmp_path, ia):
    runner = Corredor(texto="ok")
    textos = Textos(conf(ia), tmp_path, buscar=lambda i: "/b/" + i, runner=runner)
    await textos.completar("mrs", "p", claude=prohibido_claude)
    await textos.completar("mrs", "p", claude=prohibido_claude)
    primera, segunda = (Path(c) for c in runner.cwds)
    assert primera != segunda and primera.parent == segunda.parent == tmp_path
    assert runner.vacio_al_entrar and not primera.exists() and not segunda.exists()
    if ia == "codex":
        assert Path(runner.argv[runner.argv.index("--output-last-message") + 1]).parent == segunda
    assert list(tmp_path.iterdir()) == []


@sync
async def test_la_carpeta_se_borra_aunque_el_cli_falle(tmp_path):
    runner = Corredor("timeout")
    await Textos(conf("codex"), tmp_path, buscar=lambda i: "/b/codex", runner=runner).completar("mrs", "p", claude=eco("c"))
    assert Path(runner.cwd).parent == tmp_path and list(tmp_path.iterdir()) == []


@sync
async def test_gemini_devuelve_su_respuesta(tmp_path):
    r = await Textos(conf("gemini"), tmp_path, buscar=lambda ia: "/b/gemini",
                     runner=Corredor(texto="listo")).completar("reunion", "p", claude=prohibido_claude)
    assert r == Resultado("listo", "gemini")


@sync
async def test_el_entorno_va_filtrado(tmp_path, monkeypatch):
    monkeypatch.setenv("COLMENA_X", "1")
    monkeypatch.setenv("MI_TOKEN", "s")
    runner = Corredor()
    await Textos(conf("codex"), tmp_path, buscar=lambda ia: "/b/codex", runner=runner).completar("mrs", "p", claude=prohibido_claude)
    assert "COLMENA_X" not in runner.env and "MI_TOKEN" not in runner.env


@pytest.mark.parametrize("falla", ["rc1", "vacio", "json_roto", "timeout", "oserror"])
@sync
async def test_fallas_del_cli_caen_a_claude(tmp_path, falla):
    r = await Textos(conf("gemini"), tmp_path, buscar=lambda ia: "/b/gemini",
                     runner=Corredor(falla)).completar("reunion", "p", claude=eco("de claude"))
    assert r == Resultado("de claude", "claude", fallo="gemini")
    assert nota_respaldo(r) == "Lo hizo Claude porque Gemini falló"


@sync
async def test_codex_sin_texto_cae_a_claude_y_borra_el_archivo(tmp_path):
    r = await Textos(conf("codex"), tmp_path, buscar=lambda ia: "/b/codex",
                     runner=Corredor(texto="")).completar("mrs", "p", claude=eco("c"))
    assert r == Resultado("c", "claude", fallo="codex")
    assert not list(tmp_path.glob("*.txt"))


@sync
async def test_binario_ausente_usa_claude_con_nota(tmp_path):
    r = await Textos(conf("codex"), tmp_path, buscar=lambda ia: None, runner=prohibido).completar("mrs", "p", claude=eco("x"))
    assert r.fallo == "codex" and r.ia == "claude"


@sync
async def test_si_claude_tambien_falla_queda_como_hoy(tmp_path):
    r = await Textos(conf("codex"), tmp_path, buscar=lambda ia: None).completar("mrs", "p", claude=eco(None))
    assert r.texto is None


@sync
async def test_las_excepciones_de_claude_se_propagan(tmp_path):
    async def roto(prompt):
        raise RuntimeError("x")
    with pytest.raises(RuntimeError):
        await Textos(conf("claude"), tmp_path).completar("mrs", "p", claude=roto)


@sync
async def test_el_log_no_trae_la_charla(tmp_path, caplog):
    with caplog.at_level(logging.WARNING):
        await Textos(conf("gemini"), tmp_path, buscar=lambda ia: "/b/gemini",
                     runner=Corredor("rc1", texto="SECRETO")).completar("reunion", "charla privada", claude=eco("y"))
    assert caplog.records and "charla privada" not in caplog.text and "SECRETO" not in caplog.text


def test_nota_respaldo_vacia_sin_fallo():
    assert nota_respaldo(Resultado("x", "claude")) == ""
    assert nota_respaldo(Resultado("x", "codex")) == ""


@sync
async def test_valido_falso_cae_a_claude_con_nota(tmp_path):
    r = await Textos(conf("codex"), tmp_path, buscar=lambda ia: "/b/codex",
                     runner=Corredor(texto="prosa")).completar("reunion", "p", claude=eco("json"), valido=lambda t: False)
    assert r == Resultado("json", "claude", fallo="codex")
    assert not list(tmp_path.glob("*.txt"))


@sync
async def test_valido_verdadero_devuelve_el_texto_de_la_ia(tmp_path):
    vistos = []
    r = await Textos(conf("codex"), tmp_path, buscar=lambda ia: "/b/codex",
                     runner=Corredor(texto="ok")).completar("reunion", "p", claude=prohibido_claude,
                                                              valido=lambda t: vistos.append(t) or True)
    assert r == Resultado("ok", "codex") and vistos == ["ok"]


@sync
async def test_valido_no_se_aplica_a_claude(tmp_path):
    r = await Textos(conf("claude"), tmp_path).completar("reunion", "p", claude=eco("prosa"), valido=lambda t: False)
    assert r == Resultado("prosa", "claude")
