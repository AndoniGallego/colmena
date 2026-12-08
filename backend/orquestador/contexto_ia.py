"""Umbral de contexto de lo que lanza Colmena (Claude y Codex). Funciones puras; no importan el resto del paquete."""
import json
import logging
from pathlib import Path
from typing import Optional

from . import kit_trabajo

log = logging.getLogger(__name__)

VENTANA_CLAUDE = 1_000_000
VENTANA_CLAUDE_HAIKU = 200_000
VENTANA_CODEX = 1_000_000


def _umbral(valor) -> Optional[int]:
    if valor is None:
        return None
    if isinstance(valor, bool) or not isinstance(valor, int) or not 10 <= valor <= 90:
        raise ValueError("umbral de contexto inválido")
    return valor


def contexto_claude(avisa, compacta, modelo: str = "") -> tuple[dict, list[str]]:
    """Env que lee el gancho `claude-context-threshold.sh` y `--settings` con la ventana de autocompactado."""
    avisa, compacta = _umbral(avisa), _umbral(compacta)
    if avisa is not None and compacta is not None and avisa >= compacta:
        raise ValueError("«avisa» tiene que ser menor que «compacta»")
    env, ajustes = {}, {}
    if avisa is not None:
        env[kit_trabajo.nombre_variable("CTX_SAVE_PCT")] = str(avisa)
    if compacta is not None:
        env[kit_trabajo.nombre_variable("CTX_WARN_PCT")] = str(compacta)
        ventana = VENTANA_CLAUDE_HAIKU if "haiku" in (modelo or "").lower() else VENTANA_CLAUDE
        ajustes["autoCompactWindow"] = compacta * ventana // 100
    if env:
        # El `env` de ~/.claude/settings.json pisa el del proceso; el de `--settings` (flag) tiene más precedencia.
        ajustes = {"env": dict(env), **ajustes}
    return env, (["--settings", json.dumps(ajustes, separators=(",", ":"))] if ajustes else [])


def contexto_codex(compacta) -> list[str]:
    """Sin probar en vivo. El valor es un entero validado: nunca texto libre."""
    compacta = _umbral(compacta)
    if compacta is None:
        return []
    return ["-c", f"model_auto_compact_token_limit={compacta * VENTANA_CODEX // 100}"]


def fusionar_settings(argv: list[str], extra: list[str], leer=lambda ruta: Path(ruta).read_text("utf-8")) -> list[str]:
    """Un solo `--settings` con los dos JSON. Si el del argv no se puede leer, queda el argv como estaba."""
    if not extra:
        return list(argv)
    if "--settings" not in argv:
        return [*argv, *extra]
    i = argv.index("--settings") + 1
    try:
        valor = argv[i]
        base = json.loads(valor if valor.lstrip().startswith("{") else leer(valor))
        agregado = json.loads(extra[1])
    except (IndexError, OSError, ValueError) as exc:
        log.warning("no pude leer el --settings para sumarle el contexto (%s)", type(exc).__name__)
        return list(argv)
    if not isinstance(base, dict) or not isinstance(agregado, dict):
        return list(argv)
    union = {**base, **agregado}
    if isinstance(base.get("env"), dict) and isinstance(agregado.get("env"), dict):
        union["env"] = {**base["env"], **agregado["env"]}
    return [*argv[:i], json.dumps(union, separators=(",", ":")), *argv[i + 1:]]
