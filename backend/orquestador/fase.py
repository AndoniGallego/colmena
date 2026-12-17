"""Los cuatro estados de una sesión que ve Ando: Trabajando, Te necesita, Terminó y Quieta.

`termino` lo marca ReplyTracker (fin de turno con bloque estado limpio que Ando todavía no miró);
el front calcula lo mismo en lib/estadoVisual.ts.
"""
from typing import Literal

Fase = Literal["trabajando", "necesita", "termino", "quieta", "unknown"]
QUIETOS = ("idle", "done")


def cierre_terminado(estado) -> bool:
    """El bloque ```estado``` cierra el trabajo: tiene algo y no pide nada. `falta` no frena: va como texto chico."""
    return isinstance(estado, dict) and bool(estado) and not estado.get("pide")


def con_abejas(agent: dict) -> bool:
    return (bool(agent.get("fondo")) or (agent.get("subagentes_trabajando") or 0) > 0
            or any(t.get("estado") == "corriendo" for t in agent.get("trabajadores") or []))


def fase_de(agent: dict) -> Fase:
    if agent.get("status") == "blocked" or agent.get("asks_user") or agent.get("traba"):
        return "necesita"
    if agent.get("status") == "working" or con_abejas(agent):
        return "trabajando"
    if agent.get("termino"):
        return "termino"
    return "unknown" if agent.get("status") == "unknown" else "quieta"


def termino_real(agent: dict) -> bool:
    """El turno quedó cerrado de verdad (sin pregunta, sin abejas y con estado limpio): es para avisar «terminó»."""
    return (agent.get("status") in QUIETOS and not agent.get("asks_user") and not agent.get("traba")
            and not con_abejas(agent) and cierre_terminado(agent.get("estado")))
