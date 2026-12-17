"""Umbral de contexto de lo que lanza Colmena (Claude y Codex). Funciones puras; no importan el resto del paquete."""
import json
import logging
from pathlib import Path
from typing import Mapping, Optional

from . import kit_trabajo

log = logging.getLogger(__name__)

VENTANA_CLAUDE = 1_000_000
VENTANA_CLAUDE_HAIKU = 200_000
VENTANA_CODEX = 1_000_000
FAMILIAS_1M = ("opus", "fable")


def ventana_claude(modelo: str) -> int:
    """1M para opus y fable o con sufijo [1m]; todo lo demás, incluido lo que no se reconoce, 200k (avisar de más es lo seguro).

    Copia en `ganchos/colmena_gancho.py` (stdlib, sin imports del paquete): mantenerlas iguales.
    """
    m = (modelo or "").lower()
    return VENTANA_CLAUDE if "[1m]" in m or any(f in m for f in FAMILIAS_1M) else VENTANA_CLAUDE_HAIKU


MODELO_POR_DEFECTO = "opus"


def _modelo_de_settings() -> str:
    try:
        datos = json.loads((Path.home() / ".claude" / "settings.json").read_text("utf-8"))
        valor = datos.get("model") if isinstance(datos, dict) else None
    except (OSError, ValueError):
        return ""
    return valor if isinstance(valor, str) else ""


def modelo_efectivo(modelo: str = "", entorno: Optional[Mapping[str, str]] = None) -> str:
    """El modelo que usará Claude: `--model`, ANTHROPIC_MODEL del hijo, `model` del settings del usuario y, si nada, opus."""
    return modelo or (entorno or {}).get("ANTHROPIC_MODEL") or _modelo_de_settings() or MODELO_POR_DEFECTO


def _umbral(valor) -> Optional[int]:
    if valor is None:
        return None
    if isinstance(valor, bool) or not isinstance(valor, int) or not 10 <= valor <= 90:
        raise ValueError("umbral de contexto inválido")
    return valor


def contexto_claude(avisa, compacta, modelo: str = "", entorno: Optional[Mapping[str, str]] = None) -> tuple[dict, list[str]]:
    """Env que lee el gancho `claude-context-threshold.sh` y `--settings` con la ventana de autocompactado."""
    avisa, compacta = _umbral(avisa), _umbral(compacta)
    if avisa is not None and compacta is not None and avisa >= compacta:
        raise ValueError("«avisa» tiene que ser menor que «compacta»")
    env, ajustes = {}, {}
    # Con el nombre del kit de trabajo (lo lee su gancho) y con el de Colmena (lo lee el gancho de Colmena).
    nombres = lambda n: {kit_trabajo.nombre_variable(n), f"COLMENA_{n}"}
    if avisa is not None:
        env.update(dict.fromkeys(nombres("CTX_SAVE_PCT"), str(avisa)))
    if compacta is not None:
        env.update(dict.fromkeys(nombres("CTX_WARN_PCT"), str(compacta)))
        ventana = ventana_claude(modelo_efectivo(modelo, entorno))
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
