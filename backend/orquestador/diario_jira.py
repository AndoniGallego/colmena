"""Tickets de Jira para el diario del notch, de solo lectura.

Es la única excepción a "`claude -p` sin herramientas": solo las tres de lectura de `HERRAMIENTAS_JIRA`, fijadas por
test. El conector Atlassian es de claude.ai: se carga solo (sin `--mcp-config`) y `--strict-mcp-config` lo dejaría
afuera, así que no se usa. Lo acotan `--tools ""` (ninguna herramienta propia), `--allowedTools` con las tres de
lectura, `--disallowedTools` con las de escritura por nombre y `--permission-mode dontAsk` (lo que no está permitido
se deniega sin preguntar). Probado en vivo: un comentario quedó en `permission_denials` sin llegar a Jira.

Defensa extra, fail-closed (salida `stream-json`): si el `init` no muestra el conector, `sin_configurar`; si lo muestra
sin las tres de lectura, con un `tool_use` de otra herramienta, o con un `result` cuyas `permission_denials` no son una
lista vacía (cualquier denegación, de lo que sea), la fuente queda en `fallo` con el motivo
(`JiraBloqueada.detalle`), nunca vacía.

El texto de los tickets es dato: se valida, se redacta y se corta; nunca decide una URL ni una acción.
"""
import json
import re
import shutil
from pathlib import Path
from typing import Awaitable, Callable, Optional

from .claude_cli import headless_env, json_suelto
from .diario import FuenteSinConfigurar, _corto
from .uso import valid_modelo

PREFIJO = "mcp__claude_ai_Atlassian_MCP__"
HERRAMIENTAS_JIRA: tuple[str, ...] = tuple(PREFIJO + n for n in (
    "getAccessibleAtlassianResources", "searchJiraIssuesUsingJql", "getJiraIssue"))
ESCRITURA_JIRA: tuple[str, ...] = tuple(PREFIJO + n for n in (
    "createJiraIssue", "editJiraIssue", "transitionJiraIssue", "addOrEditJiraIssueComment",
    "executeWrite", "executeDestructive", "addGraphContext"))
CLAVE_RE = re.compile(r"^[A-Z][A-Z0-9]+-\d+$")
PROYECTO_RE = re.compile(r"^[A-Z][A-Z0-9]{1,9}$")
MAX_TICKETS = 20
MAX_TITULO = 140
MAX_CORTO = 60

PROMPT = """Buscá en Jira ({host}) con searchJiraIssuesUsingJql (el cloudId sale de getAccessibleAtlassianResources), JQL:
project = {proyecto} AND assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC
Traé hasta {maximo} tickets. No cambies nada en Jira.

Respondé SOLO un objeto JSON, sin texto alrededor:
{{"tickets": [{{"clave": "PS9-1", "titulo": "...", "estado": "...", "sprint": "..."}}]}}
"""

Run = Callable[[list, bytes, str, dict], Awaitable[tuple]]
ArmarArgs = Callable[[str, str, float], Optional[list]]


class JiraSinRespuesta(Exception):
    """`claude -p` no devolvió una respuesta utilizable."""


class JiraBloqueada(Exception):
    """La corrida no fue de solo lectura como se pidió: el diario la muestra como fuente caída, con el motivo."""

    def __init__(self, detalle: str):
        super().__init__(detalle)
        self.detalle = detalle


DETALLE_SIN_LECTURA = "el conector de Jira no trajo las herramientas de lectura"
DETALLE_ESCRITURA = "intentó escribir en Jira: lo frené y no uso esa respuesta"
DETALLE_DENEGADA = "pidió una herramienta que no es de lectura de Jira: no uso esa respuesta"
DETALLE_OTRA = "usó una herramienta que no es de lectura de Jira: no uso esa respuesta"
DETALLE_SIN_DENEGACIONES = "la respuesta no dijo qué herramientas se negaron: no la uso"


def _usadas(eventos: list) -> list:
    """Los nombres de los `tool_use` de los mensajes del asistente."""
    nombres = []
    for e in eventos:
        mensaje = e.get("message") if e.get("type") == "assistant" else None
        contenido = mensaje.get("content") if isinstance(mensaje, dict) else None
        for bloque in contenido if isinstance(contenido, list) else []:
            if isinstance(bloque, dict) and bloque.get("type") == "tool_use":
                nombres.append(bloque.get("name"))
    return nombres


def args_jira(binary: str, modelo: str, budget: float) -> Optional[list]:
    """Los argumentos de `claude -p` con solo las `HERRAMIENTAS_JIRA` del conector Atlassian (ver el docstring)."""
    flag = ["--max-budget-usd", f"{budget:g}"] if budget > 0 else []
    return [binary, "-p", "--model", modelo, *flag, "--output-format", "stream-json", "--verbose",
            "--permission-mode", "dontAsk", "--tools", "", "--no-session-persistence",
            "--allowedTools", *HERRAMIENTAS_JIRA, "--disallowedTools", *ESCRITURA_JIRA]


def _eventos(out: bytes) -> list:
    eventos = []
    for linea in (out or b"").decode("utf-8", "replace").splitlines():
        try:
            obj = json.loads(linea)
        except ValueError:
            continue
        if isinstance(obj, dict):
            eventos.append(obj)
    return eventos


def _texto_stream(rc: int, out: bytes) -> Optional[str]:
    """El texto del `result` de una corrida de solo lectura; `None` si salió mal. Lanza `FuenteSinConfigurar` sin
    conector, `JiraBloqueada` si no fue de solo lectura y `JiraSinRespuesta` si ni arrancó."""
    eventos = _eventos(out)
    init = next((e for e in eventos if e.get("type") == "system" and e.get("subtype") == "init"), None)
    if init is None:
        raise JiraSinRespuesta()
    herramientas = init.get("tools")
    herramientas = [h for h in herramientas if isinstance(h, str)] if isinstance(herramientas, list) else []
    if not any(h.startswith(PREFIJO) for h in herramientas):
        raise FuenteSinConfigurar()
    if not set(HERRAMIENTAS_JIRA) <= set(herramientas):
        raise JiraBloqueada(DETALLE_SIN_LECTURA)
    if any(n not in HERRAMIENTAS_JIRA for n in _usadas(eventos)):
        raise JiraBloqueada(DETALLE_OTRA)
    resultado = next((e for e in reversed(eventos) if e.get("type") == "result"), None)
    if resultado is None:
        return None
    denegadas = resultado.get("permission_denials")
    if not isinstance(denegadas, list):
        raise JiraBloqueada(DETALLE_SIN_DENEGACIONES)
    if denegadas:
        escritura = any(isinstance(d, dict) and d.get("tool_name") in ESCRITURA_JIRA for d in denegadas)
        raise JiraBloqueada(DETALLE_ESCRITURA if escritura else DETALLE_DENEGADA)
    if rc != 0 or resultado.get("is_error") or not isinstance(resultado.get("result"), str):
        return None
    return resultado["result"]


def _ticket(crudo) -> Optional[dict]:
    if not isinstance(crudo, dict):
        return None
    clave = crudo.get("clave")
    if not isinstance(clave, str) or not CLAVE_RE.fullmatch(clave):
        return None
    return {"clave": clave, "titulo": _corto(crudo.get("titulo"), MAX_TITULO),
            "estado": _corto(crudo.get("estado"), MAX_CORTO), "sprint": _corto(crudo.get("sprint"), MAX_CORTO)}


def _presupuesto(cfg) -> float:
    usd = getattr(cfg, "dios_tope_mensaje_usd", 0)
    return float(usd) if isinstance(usd, (int, float)) and not isinstance(usd, bool) and usd > 0 else 0.0


async def fuente_jira(cfg, run: Run, *, workdir: Optional[Path] = None, armar_args: ArmarArgs = args_jira) -> dict:
    host = str(getattr(cfg, "jira_host", "") or "").strip()
    proyecto = str(getattr(cfg, "jira_proyecto", "") or "")
    if not host or not PROYECTO_RE.fullmatch(proyecto):
        return {"estado": "sin_configurar"}
    binary = getattr(cfg, "claude_bin", "") or shutil.which("claude") or "claude"
    args = armar_args(binary, valid_modelo(getattr(cfg, "dios_modelo", "")), _presupuesto(cfg))
    if args is None:
        return {"estado": "sin_configurar"}
    prompt = PROMPT.format(host=host, proyecto=proyecto, maximo=MAX_TICKETS)
    carpeta = workdir or Path.home()
    carpeta.mkdir(parents=True, exist_ok=True, mode=0o700)
    rc, out, _err = await run(args, prompt.encode(), str(carpeta), headless_env())
    try:
        texto = _texto_stream(rc, out)
    except FuenteSinConfigurar:
        return {"estado": "sin_configurar"}
    respuesta = json_suelto(texto) if texto is not None else None
    if respuesta is None or not isinstance(respuesta.get("tickets"), list):
        raise JiraSinRespuesta()
    tickets = [t for t in (_ticket(c) for c in respuesta["tickets"][:MAX_TICKETS]) if t is not None]
    return {"estado": "ok", "tickets": tickets}


def fuente_diario(cfg, run: Run, *, workdir: Optional[Path] = None, armar_args: ArmarArgs = args_jira):
    """La fuente `jira` del `DiarioService`: ítems de ticket, o `FuenteSinConfigurar`."""
    async def fuente() -> dict:
        res = await fuente_jira(cfg, run, workdir=workdir, armar_args=armar_args)
        if res.get("estado") != "ok":
            raise FuenteSinConfigurar()
        items = []
        for t in res["tickets"]:
            estado = f"{t['estado']} · {t['sprint']}" if t["sprint"] else t["estado"]
            items.append({"ref": t["clave"], "texto": t["titulo"], "estado": estado, "ticket": True})
        return {"items": items}

    return fuente
