import asyncio
import json
from types import SimpleNamespace

import pytest

from orquestador.diario import FuenteSinConfigurar
from orquestador.claude_cli import ClaudeTimeout
from orquestador.diario_jira import ESCRITURA_JIRA, HERRAMIENTAS_JIRA, JiraBloqueada, args_jira, fuente_diario, fuente_jira

A = "mcp__claude_ai_Atlassian_MCP__"
FIJADAS = (A + "getAccessibleAtlassianResources", A + "searchJiraIssuesUsingJql", A + "getJiraIssue")
PROHIBIDAS = ("create", "edit", "transition", "comment", "update", "write", "destructive")


def cfg(**extra):
    base = {"jira_host": "ejemplo.atlassian.net", "jira_proyecto": "PS9", "claude_bin": "claude",
            "dios_modelo": "sonnet", "dios_tope_mensaje_usd": 0.5}
    return SimpleNamespace(**{**base, **extra})


SIN_LISTA = object()


def stream(tickets=None, *, herramientas=FIJADAS, denegadas=(), texto=None, is_error=False, usadas=(A + "searchJiraIssuesUsingJql",),
           denials=None) -> bytes:
    """Salida de `claude -p --output-format stream-json --verbose` de ejemplo (sin red: nunca se llama a claude)."""
    init = {"type": "system", "subtype": "init", "tools": list(herramientas),
            "mcp_servers": [{"name": "claude.ai Atlassian MCP", "status": "connected"}] if herramientas else []}
    asistente = {"type": "assistant", "message": {"content": [{"type": "text", "text": "busco"}] + [
        {"type": "tool_use", "id": f"t{i}", "name": n, "input": {}} for i, n in enumerate(usadas)]}}
    resultado = {"type": "result", "subtype": "success", "is_error": is_error,
                 "result": texto if texto is not None else json.dumps({"tickets": tickets or []}),
                 "permission_denials": [{"tool_name": n, "tool_use_id": "t1", "tool_input": {}} for n in denegadas]}
    if denials is SIN_LISTA:
        del resultado["permission_denials"]
    elif denials is not None:
        resultado["permission_denials"] = denials
    return "\n".join(json.dumps(x) for x in (init, asistente, resultado)).encode()


def respuesta(tickets) -> bytes:
    return stream(tickets)


class Run:
    def __init__(self, out=b"", rc=0, error=None):
        self.out, self.rc, self.error = out, rc, error
        self.llamadas: list = []

    async def __call__(self, args, stdin, cwd, env):
        self.llamadas.append((args, stdin, cwd, env))
        if self.error:
            raise self.error
        return self.rc, self.out, b""


def con_args(binary, modelo, budget):
    return args_jira(binary, modelo, budget)


def test_lista_exacta():
    assert HERRAMIENTAS_JIRA == FIJADAS
    for nombre in HERRAMIENTAS_JIRA:
        assert not any(p in nombre.lower() for p in PROHIBIDAS), nombre


def test_args_solo_lectura():
    args = args_jira("claude", "sonnet", 0.5)
    assert args[:2] == ["claude", "-p"]
    # Sin --strict-mcp-config: el conector Atlassian es de claude.ai y ese flag lo deja afuera.
    assert "--strict-mcp-config" not in args
    assert args[args.index("--permission-mode") + 1] == "dontAsk"
    assert args[args.index("--tools") + 1] == ""
    assert args[args.index("--output-format") + 1] == "stream-json" and "--verbose" in args
    i, j = args.index("--allowedTools"), args.index("--disallowedTools")
    assert tuple(args[i + 1:j]) == HERRAMIENTAS_JIRA
    assert tuple(args[j + 1:j + 1 + len(ESCRITURA_JIRA)]) == ESCRITURA_JIRA
    for nombre in ("Bash", "Read", "Write", "Edit", "*", "--mcp-config", "--dangerously-skip-permissions"):
        assert nombre not in args
    assert all(a.startswith(A) for a in args[i + 1:j])


def test_escritura_por_nombre():
    nombres = {n.removeprefix(A) for n in ESCRITURA_JIRA}
    assert nombres == {"createJiraIssue", "editJiraIssue", "transitionJiraIssue", "addOrEditJiraIssueComment",
                       "executeWrite", "executeDestructive", "addGraphContext"}
    assert not set(ESCRITURA_JIRA) & set(HERRAMIENTAS_JIRA)


def test_sin_conector_sin_configurar():
    run = Run(stream(herramientas=()))
    assert asyncio.run(fuente_jira(cfg(), run)) == {"estado": "sin_configurar"}
    with pytest.raises(FuenteSinConfigurar):
        asyncio.run(fuente_diario(cfg(), Run(stream(herramientas=())))())


def test_init_sin_las_tres_de_lectura_es_fallo_visible():
    run = Run(stream([{"clave": "PS9-1", "titulo": "x", "estado": "e", "sprint": ""}], herramientas=FIJADAS[1:]))
    with pytest.raises(JiraBloqueada) as e:
        asyncio.run(fuente_jira(cfg(), run))
    assert e.value.detalle


def test_escritura_denegada_es_fallo_visible_aunque_traiga_tickets():
    run = Run(stream([{"clave": "PS9-1", "titulo": "x", "estado": "e", "sprint": ""}],
                     denegadas=[A + "addOrEditJiraIssueComment"]))
    with pytest.raises(JiraBloqueada) as e:
        asyncio.run(fuente_diario(cfg(), run)())
    assert "escrib" in e.value.detalle


@pytest.mark.parametrize("denegada", ["mcp__claude_ai_Slack__slack_send_message",
                                      A + "searchConfluence", A + "getJiraIssue"])
def test_cualquier_denegacion_es_fallo(denegada):
    run = Run(stream([{"clave": "PS9-1", "titulo": "x", "estado": "e", "sprint": ""}], denegadas=[denegada]))
    with pytest.raises(JiraBloqueada) as e:
        asyncio.run(fuente_jira(cfg(), run))
    assert e.value.detalle


def test_tool_use_de_otra_herramienta_es_fallo():
    run = Run(stream([], usadas=(A + "searchJiraIssuesUsingJql", A + "searchConfluence")))
    with pytest.raises(JiraBloqueada):
        asyncio.run(fuente_jira(cfg(), run))


@pytest.mark.parametrize("denials", [SIN_LISTA, None, "ninguna", {"a": 1}])
def test_result_sin_lista_de_denegaciones_es_fallo(denials):
    raw = stream([], denials=denials)
    if denials is None:
        raw = raw.replace(b'"permission_denials": []', b'"permission_denials": null')
    with pytest.raises(JiraBloqueada):
        asyncio.run(fuente_jira(cfg(), Run(raw)))


def test_caso_normal_con_las_tres_de_lectura():
    run = Run(stream([{"clave": "PS9-2", "titulo": "y", "estado": "e", "sprint": ""}], usadas=FIJADAS))
    assert [t["clave"] for t in asyncio.run(fuente_jira(cfg(), run))["tickets"]] == ["PS9-2"]


def test_timeout_es_fallo():
    with pytest.raises(ClaudeTimeout):
        asyncio.run(fuente_jira(cfg(), Run(error=ClaudeTimeout())))


def test_resultado_con_error_es_fallo():
    with pytest.raises(Exception):
        asyncio.run(fuente_jira(cfg(), Run(stream(texto="no pude", is_error=True))))


def test_sin_host_sin_configurar():
    run = Run(respuesta([]))
    assert asyncio.run(fuente_jira(cfg(jira_host=""), run, armar_args=con_args)) == {"estado": "sin_configurar"}
    assert run.llamadas == []


def test_proyecto_invalido_sin_configurar():
    run = Run(respuesta([]))
    res = asyncio.run(fuente_jira(cfg(jira_proyecto="PS9 OR 1=1"), run, armar_args=con_args))
    assert res == {"estado": "sin_configurar"}
    assert run.llamadas == []


def test_salida_validada():
    run = Run(respuesta([
        {"clave": "ps9-1; drop", "titulo": "Inválida", "estado": "En curso", "sprint": "S1"},
        {"clave": "PS9-97", "titulo": "Token glpat-abcdef123456 en el log", "estado": "En curso", "sprint": "S12"},
        "no es un ticket",
    ]))
    res = asyncio.run(fuente_jira(cfg(), run, armar_args=con_args))
    assert res["estado"] == "ok"
    assert [t["clave"] for t in res["tickets"]] == ["PS9-97"]
    t = res["tickets"][0]
    assert "glpat-" not in t["titulo"] and "«oculto»" in t["titulo"]
    assert t["estado"] == "En curso" and t["sprint"] == "S12"
    args, stdin, _cwd, _env = run.llamadas[0]
    assert args == con_args("claude", "sonnet", 0.5)
    assert b"project = PS9" in stdin


def test_textos_cortados():
    run = Run(respuesta([{"clave": "PS9-1", "titulo": "x" * 500, "estado": "e" * 200, "sprint": None}]))
    t = asyncio.run(fuente_jira(cfg(), run, armar_args=con_args))["tickets"][0]
    assert len(t["titulo"]) <= 140 and len(t["estado"]) <= 60 and t["sprint"] == ""


def test_run_falla():
    run = Run(error=OSError("sin claude"))
    with pytest.raises(OSError):
        asyncio.run(fuente_jira(cfg(), run, armar_args=con_args))


def test_respuesta_rota_es_fallo():
    run = Run(b"no es json", rc=1)
    with pytest.raises(Exception):
        asyncio.run(fuente_jira(cfg(), run, armar_args=con_args))


def test_fuente_diario_items():
    run = Run(respuesta([{"clave": "PS9-97", "titulo": "Envíos", "estado": "En curso", "sprint": "S12"}]))
    res = asyncio.run(fuente_diario(cfg(), run, armar_args=con_args)())
    assert res == {"items": [{"ref": "PS9-97", "texto": "Envíos", "estado": "En curso · S12", "ticket": True}]}
