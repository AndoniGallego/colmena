"""Adaptadores de cada IA (Claude, Cursor, Codex, Gemini): argv, login, resumen y entorno. Funciones puras, sin lanzar nada.

Los argv de Codex y Gemini están sin probar en vivo (los CLI no estaban instalados al escribirlos).
"""
import json
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from . import kit_trabajo
from .claude_cli import modelo_valido
from .contexto_ia import contexto_claude, contexto_codex, fusionar_settings  # noqa: F401  (reexportados)

IAS = ("claude", "cursor", "codex", "gemini")
SANDBOX_CLAUDE = '{"sandbox":{"enabled":true,"autoAllowBashIfSandboxed":true}}'
PROMPT_STDIN = "Seguí las instrucciones que llegaron por la entrada."
ULTIMO = "ultimo.txt"

FLAGS_CURSOR = frozenset({"--force", "-f", "--yolo", "--auto-review", "--approve-mcps", "--api-key", "-H",
                          "--header", "-e", "--endpoint", "--add-dir", "--plugin-dir", "-w", "--worktree"})
_FLAGS_CODEX = frozenset({"--dangerously-bypass-approvals-and-sandbox", "--yolo", "--full-auto", "danger-full-access",
                          "--add-dir", "-c", "--config", "-p", "--profile"})
_FLAGS_GEMINI = frozenset({"-y", "--yolo", "yolo", "auto_edit", "--include-directories", "-s", "--sandbox"})
_FLAGS_CLAUDE = frozenset({"--dangerously-skip-permissions", "--allow-dangerously-skip-permissions",
                           "bypassPermissions", "--add-dir", "--plugin-dir", "--mcp-config"})

# Sin probar en vivo, confirmar en Tarea 12. Codex parsea el valor de `-c` como TOML (`{}`: tabla vacía, sin MCP);
# Gemini solo habilita los MCP de la lista (un nombre que no existe: ninguno) y `--extensions none` apaga las extensiones.
SIN_MCP_CODEX = ("-c", "mcp_servers={}")
SIN_MCP_GEMINI = ("--allowed-mcp-server-names", "__ninguno__", "--extensions", "none")

_ENV_PREFIJOS = ("ORQ_", "COLMENA_", "CLAUDE", "ANTHROPIC", "GITLAB", "GLAB", "AWS_", "SSH_AUTH_SOCK", "SSH_AGENT_PID")
_ENV_CONTIENE = ("TOKEN", "SECRET", "PASSWORD", "KEY", "CREDENTIAL")


@dataclass(frozen=True)
class Motor:
    id: str
    nombre: str
    binarios: tuple[str, ...]
    prohibidos: frozenset[str]
    aislamiento: bool  # sirve para abejas con escritura
    probada: bool  # probada en vivo
    texto: bool  # sirve para trabajos de texto


MOTORES: dict[str, Motor] = {
    "claude": Motor("claude", "Claude", ("claude",), _FLAGS_CLAUDE, True, False, False),
    "cursor": Motor("cursor", "Cursor", ("cursor-agent",), FLAGS_CURSOR, True, True, False),
    "codex": Motor("codex", "Codex", ("codex",), _FLAGS_CODEX, True, False, True),
    "gemini": Motor("gemini", "Gemini", ("gemini",), _FLAGS_GEMINI, False, False, True),
}
_NOMBRES_OBRERA = {"claude": "abeja Claude (de fondo)", "cursor": "abeja Cursor", "codex": "abeja Codex",
                   "gemini": "abeja Gemini"}
_LOGIN = {"codex": (".codex", "auth.json"), "gemini": (".gemini", "oauth_creds.json")}


def motor(ia: str) -> Motor:
    return MOTORES[ia]


def nombre_obrera(ia: str) -> str:
    return _NOMBRES_OBRERA[motor(ia).id]


def buscar(ia: str, which=shutil.which, home: Optional[Path] = None) -> Optional[str]:
    local = (home or Path.home()) / ".local" / "bin"
    for nombre in motor(ia).binarios:
        ruta = which(nombre)
        if ruta:
            return ruta
        candidato = local / nombre
        if candidato.is_file() and os.access(candidato, os.X_OK):
            return str(candidato)
    return None


def logueada(ia: str, home: Optional[Path] = None) -> Optional[bool]:
    """Solo mira si existe el archivo de login (nunca lo abre). None: no se puede saber."""
    motor(ia)
    partes = _LOGIN.get(ia)
    if not partes:
        return None
    return (home or Path.home()).joinpath(*partes).is_file()


def _validar(ia: str, argv: list[str], modelo: str) -> list[str]:
    if not modelo_valido(modelo, vacio_ok=True):
        raise ValueError("modelo inválido")
    if motor(ia).prohibidos & set(argv):
        raise ValueError("flag prohibido")
    return argv


def _con_modelo(modelo: str) -> list[str]:
    return ["--model", modelo] if modelo else []


def _cursor(binario: str, ruta: str, modelo: str, extra: list[str]) -> list[str]:
    argv = [binario, "-p", "--output-format", "stream-json", "--trust", "--sandbox", "enabled", "--workspace", ruta]
    return _validar("cursor", argv + _con_modelo(modelo) + extra, modelo)


def argv_cursor(binario: str, ruta: str, modelo: str = "") -> list[str]:
    return _cursor(binario, ruta, modelo, [])


def _sin_mcp_codex(argv: list[str], *extra: str) -> list[str]:
    """Va después de validar: `-c` está prohibido para lo que viene de afuera, esto lo arma Colmena."""
    return [*argv[:2], *SIN_MCP_CODEX, *extra, *argv[2:]]


def _codex(binario: str, ruta: str, modelo: str, salida_dir: Path, sandbox: str) -> list[str]:
    argv = [binario, "exec", "--sandbox", sandbox, "--cd", ruta, "--json",
            "--output-last-message", str(salida_dir / ULTIMO), *_con_modelo(modelo), "-"]
    return _validar("codex", argv, modelo)


def _gemini(binario: str, modelo: str) -> list[str]:
    argv = [binario, "--approval-mode", "default", "--output-format", "json", *SIN_MCP_GEMINI, *_con_modelo(modelo),
            "--prompt", PROMPT_STDIN]
    return _validar("gemini", argv, modelo)


def argv_obrera(ia: str, binario: str, ruta: str, modelo: str, salida_dir: Path,
                contexto: Optional[dict] = None) -> list[str]:
    if not motor(ia).aislamiento:
        raise ValueError(f"{motor(ia).nombre} no sirve para abejas con escritura")
    if ia == "cursor":
        return _cursor(binario, ruta, modelo, [])
    contexto = contexto or {}
    if ia == "codex":
        argv = _codex(binario, ruta, modelo, salida_dir, "workspace-write")
        return _sin_mcp_codex(argv, *contexto_codex(contexto.get("compacta")))
    argv = [binario, "-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "acceptEdits",
            "--settings", SANDBOX_CLAUDE, "--strict-mcp-config", "--no-session-persistence", *_con_modelo(modelo)]
    _validar("claude", argv, modelo)
    _, extra = contexto_claude(contexto.get("avisa"), contexto.get("compacta"), modelo)
    return fusionar_settings(argv, extra)


def argv_revisor(ia: str, binario: str, ruta: str, modelo: str, salida_dir: Path) -> list[str]:
    if ia == "cursor":
        return _cursor(binario, ruta, modelo, ["--mode", "ask"])
    if ia == "codex":
        return _sin_mcp_codex(_codex(binario, ruta, modelo, salida_dir, "read-only"))
    if ia == "gemini":
        return _gemini(binario, modelo)
    raise ValueError(f"{motor(ia).nombre} no tiene revisor de fondo")


def argv_texto(ia: str, binario: str, modelo: str, salida: Path) -> list[str]:
    if not motor(ia).texto:
        raise ValueError(f"{motor(ia).nombre} no sirve para trabajos de texto")
    if ia == "gemini":
        return _gemini(binario, modelo)
    argv = [binario, "exec", "--sandbox", "read-only", "--skip-git-repo-check",
            "--output-last-message", str(salida), *_con_modelo(modelo), "-"]
    return _sin_mcp_codex(_validar("codex", argv, modelo))


def _leer(ruta: Path) -> str:
    try:
        return ruta.read_text("utf-8", "replace")
    except OSError:
        return ""


def resumen_final(ia: str, cola: str, salida_dir: Path) -> str:
    """Texto final crudo de la IA, sin recortar ni redactar."""
    if ia == "codex":
        return _leer(salida_dir / ULTIMO)
    ultimo = ""
    for linea in cola.splitlines():
        try:
            ev = json.loads(linea)
        except ValueError:
            continue
        if isinstance(ev, dict) and ev.get("type") == "result" and isinstance(ev.get("result"), str):
            ultimo = ev["result"]
    return ultimo


def texto_de(ia: str, rc: int, out: bytes, salida: Path) -> Optional[str]:
    if rc != 0:
        return None
    if ia == "codex":
        return _leer(salida) if salida.is_file() else None
    if ia == "gemini":
        try:
            dato = json.loads(out.decode("utf-8", "replace"))
        except ValueError:
            return None
        resp = dato.get("response") if isinstance(dato, dict) else None
        return resp if isinstance(resp, str) else None
    return None


def env_filtrado(base: Optional[dict] = None) -> dict:
    """Sin credenciales que la IA no necesita; HOME y PATH quedan (cada CLI usa su login)."""
    out = {}
    for k, v in (os.environ if base is None else base).items():
        up = k.upper()
        if up.startswith(_ENV_PREFIJOS) or any(p in up for p in _ENV_CONTIENE):
            continue
        out[k] = v
    return out


def env_obrera(ia: str, contexto: Optional[dict] = None) -> dict:
    env = {k: v for k, v in env_filtrado().items() if not k.startswith((kit_trabajo.nombre_variable("CTX_"), "COLMENA_CTX_"))}
    if ia == "claude":
        env["COLMENA_OBRERA_FONDO"] = "1"
        contexto = contexto or {}
        env.update(contexto_claude(contexto.get("avisa"), contexto.get("compacta"))[0])
    return env
