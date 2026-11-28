import asyncio
import json
import os
import re
from typing import Optional

from .enchufe import VARIABLES_PROPIAS

MODELO_RE = re.compile(r"^[A-Za-z0-9._\-\[\]=,]{1,80}$")
CLAUDE_TIMEOUT = 180.0


class ClaudeTimeout(Exception):
    """`claude -p` no terminó dentro del tiempo y se lo mató."""


def modelo_valido(modelo, vacio_ok: bool = False) -> bool:
    """Nombre de modelo apto para ir como argumento: sin espacios ni guion inicial. Vacío solo si `vacio_ok`."""
    if not isinstance(modelo, str):
        return False
    if not modelo:
        return vacio_ok
    return bool(MODELO_RE.fullmatch(modelo)) and not modelo.startswith("-")


def fmt_tokens(n: int) -> str:
    return f"{n:,}".replace(",", ".")


def headless_env() -> dict:
    # Si el server se lanzó desde un pane, herdr apuntaría a ese pane al omitir el target.
    return {k: v for k, v in os.environ.items() if k not in VARIABLES_PROPIAS}


def args_headless(binary: str, modelo: str, budget: float) -> list:
    flag = ["--max-budget-usd", f"{budget:g}"] if budget > 0 else []
    return [binary, "-p", "--model", modelo, *flag, "--output-format", "json", "--tools", "", "--strict-mcp-config"]


def parse_headless(out: bytes) -> dict:
    """El objeto JSON que imprime `claude -p --output-format json`; {} si no es utilizable."""
    try:
        obj = json.loads(out or b"null")
    except ValueError:
        return {}
    return obj if isinstance(obj, dict) else {}


def resultado_headless(rc: int, obj: dict) -> "str | None":
    """El texto del resultado, o None si salió mal (rc, is_error, sin texto)."""
    if rc != 0 or obj.get("is_error") or not isinstance(obj.get("result"), str):
        return None
    return obj["result"]


async def run_claude(args: list, stdin: bytes, cwd: str, env: dict, timeout: float = CLAUDE_TIMEOUT) -> tuple:
    proc = await asyncio.create_subprocess_exec(*args, cwd=cwd, env=env, stdin=asyncio.subprocess.PIPE,
                                                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        out, err = await asyncio.wait_for(proc.communicate(stdin), timeout)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        raise ClaudeTimeout()
    return proc.returncode, out, err


def json_suelto(text: str) -> Optional[dict]:
    """El primer objeto JSON entre la primera `{` y la última `}` del texto; None si no hay uno válido."""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        data = json.loads(text[start:end + 1])
    except ValueError:
        return None
    return data if isinstance(data, dict) else None
