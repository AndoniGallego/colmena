"""Forma de las entradas de hooks de Colmena en settings.json de Claude."""

from __future__ import annotations

import shlex
from pathlib import Path

EVENTOS_ASYNC = (
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "PostToolUseFailure",
    "Notification",
    "Stop",
    "SubagentStop",
)
TIMEOUT_ASYNC = 10
# Comando aparte y sincrónico: un hook async no puede inyectar additionalContext (línea «Contexto usado»);
# no toca el socket, así que la telemetría async no espera a nadie.
TIMEOUT_CONTEXTO = 2
# Piso fijo de permisos: sincrónico, sin socket. Falla cerrado: si python no arranca, la cola contesta `ask`.
TIMEOUT_PISO = 10
ASK_PISO = (
    '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask",'
    '"permissionDecisionReason":"Colmena no pudo revisar este comando: te lo pregunta"}}'
)
_COLA_PISO = ["||", "printf", "%s", ASK_PISO]
SCRIPT = Path(__file__).with_name("colmena_gancho.py").resolve()

_EVENTOS_CON_MATCHER = frozenset({"PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"})


def comando(script: Path, origen: str = "global", espera: int | None = None, modo: str | None = None) -> str:
    partes = [f"COLMENA_GANCHO_ORIGEN={origen}"]
    if modo is not None:
        partes.append(f"COLMENA_GANCHO_MODO={modo}")
    if espera is not None:
        partes.append(f"COLMENA_GANCHO_ESPERA={espera + 5}")
    partes.extend(["python3", "-I", "-S", shlex.quote(str(script.resolve()))])
    cola = _COLA_PISO if modo == "piso" else ["||", "true"]
    partes.extend(shlex.quote(t) if t != "||" else t for t in cola)
    return " ".join(partes)


def es_de_colmena(cmd: object) -> bool:
    if not isinstance(cmd, str):
        return False
    try:
        tokens = shlex.split(cmd)
    except ValueError:
        return False
    if not tokens:
        return False
    tiene_origen = any(t.startswith("COLMENA_GANCHO_ORIGEN=") for t in tokens)
    if not tiene_origen:
        return False
    if "python3" not in tokens or "-I" not in tokens or "-S" not in tokens:
        return False
    script_idx = len(tokens) - 1
    if len(tokens) >= 3 and tokens[-2] == "||" and tokens[-1] == "true":
        script_idx = len(tokens) - 3
    elif len(tokens) > len(_COLA_PISO) and tokens[-len(_COLA_PISO):] == _COLA_PISO:
        script_idx = len(tokens) - len(_COLA_PISO) - 1
    return Path(tokens[script_idx]).name == "colmena_gancho.py"


def _hook_entrada(script: Path, espera: int, origen: str, evento: str) -> dict:
    if evento == "PermissionRequest":
        return {
            "type": "command",
            "command": comando(script, origen=origen, espera=espera),
            "timeout": espera + 10,
        }
    return {
        "type": "command",
        "command": comando(script, origen=origen),
        "async": True,
        "timeout": TIMEOUT_ASYNC,
    }


def definiciones_hooks(script: Path, espera: int, origen: str = "global") -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for evento in EVENTOS_ASYNC:
        bloque: dict = {"hooks": [_hook_entrada(script, espera, origen, evento)]}
        if evento == "UserPromptSubmit":
            bloque["hooks"].append(
                {
                    "type": "command",
                    "command": comando(script, origen=origen, modo="contexto"),
                    "timeout": TIMEOUT_CONTEXTO,
                }
            )
        if evento in _EVENTOS_CON_MATCHER:
            bloque["matcher"] = "*"
        out[evento] = [bloque]
    if origen == "settings":
        # Solo en las sesiones del guardián: con `claude -p` un `ask` del gancho se vuelve negación.
        out["PreToolUse"].append(
            {
                "matcher": "Bash|Monitor|Write|Edit|MultiEdit|NotebookEdit",
                "hooks": [{"type": "command", "command": comando(script, origen=origen, modo="piso"), "timeout": TIMEOUT_PISO}],
            }
        )
    out["PermissionRequest"] = [
        {
            "matcher": "*",
            "hooks": [_hook_entrada(script, espera, origen, "PermissionRequest")],
        }
    ]
    return out
