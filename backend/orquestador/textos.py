"""Trabajos de texto (Reunión, MRs, Memorias) con la IA que elija Ando; si falla, los hace Claude."""
import logging
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Awaitable, Callable, Optional

from . import motores
from .claude_cli import CLAUDE_TIMEOUT, run_claude

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Resultado:
    texto: Optional[str]
    ia: str
    fallo: str = ""


def nota_respaldo(r: Resultado) -> str:
    return f"Lo hizo Claude porque {motores.motor(r.fallo).nombre} falló" if r.fallo else ""


class Textos:
    def __init__(self, config, workdir: Path, *, buscar=motores.buscar, runner=run_claude):
        self.config, self.workdir, self._buscar, self._runner = config, Path(workdir), buscar, runner

    def modelo_claude(self, trabajo: str) -> str:
        """El modelo de Ajustes si el trabajo va con Claude; vacío si no (cada llamador usa el suyo de siempre)."""
        ia, modelo = self.config.de(trabajo)
        return modelo if ia == "claude" and modelo else ""

    async def completar(self, trabajo: str, prompt: str, claude: Callable[[str], Awaitable[Optional[str]]],
                        valido: Optional[Callable[[str], bool]] = None) -> Resultado:
        ia, modelo = self.config.de(trabajo)
        if ia == "claude":
            return Resultado(await claude(prompt), "claude")
        texto = await self._con_cli(ia, modelo, prompt, valido)
        if texto:
            return Resultado(texto, ia)
        return Resultado(await claude(prompt), "claude", fallo=ia)

    async def _con_cli(self, ia: str, modelo: str, prompt: str, valido) -> Optional[str]:
        binario = self._buscar(ia)
        if not binario:
            log.warning("texto: %s no está instalada", ia)
            return None
        carpeta = None
        try:
            self.workdir.mkdir(parents=True, exist_ok=True)
            # Cada llamada en una carpeta nueva y vacía: la CLI no arranca en ningún repo ni en los datos de Colmena.
            carpeta = Path(tempfile.mkdtemp(prefix="texto-", dir=self.workdir))
            salida = carpeta / "salida.txt"
            argv = motores.argv_texto(ia, binario, modelo, salida)
            rc, out, _err = await self._runner(argv, prompt.encode(), str(carpeta), motores.env_filtrado(),
                                               CLAUDE_TIMEOUT)
            texto = motores.texto_de(ia, rc, out, salida)
        except Exception as exc:
            log.warning("texto: %s no respondió (%s)", ia, type(exc).__name__)
            return None
        finally:
            if carpeta is not None:
                shutil.rmtree(carpeta, ignore_errors=True)
        if not texto or not texto.strip():
            log.warning("texto: %s no devolvió texto", ia)
            return None
        if valido is not None and not valido(texto):
            log.warning("texto: %s devolvió un formato inválido", ia)
            return None
        return texto
