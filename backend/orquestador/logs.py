"""La única configuración de logging de los procesos de Colmena (servidor y guardián).

Cada módulo usa `logging.getLogger(__name__)`; el único nombre literal es `orquestador`, la raíz del paquete,
donde el servidor engancha el handler de telemetría para recibir los logs de todos los módulos.
"""
import logging

FORMATO_SERVIDOR = "%(levelname)s:     %(message)s"
FORMATO_GUARDIAN = "%(levelname)s %(name)s: %(message)s"


def configurar(nivel: int = logging.INFO, formato: str = FORMATO_SERVIDOR) -> None:
    logging.basicConfig(level=nivel, format=formato)
