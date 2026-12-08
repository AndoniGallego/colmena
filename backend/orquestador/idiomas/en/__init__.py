"""Catálogo castellano → inglés de los textos del servidor, partido por área.

Cada módulo de esta carpeta trae su `TEXTOS` y se suma solo; las claves son el texto en castellano tal
como lo arma el código y los `{marcadores}` toman lo que venga en ese lugar. Una clave no puede estar en
dos módulos.
"""
import importlib
import pkgutil

TEXTOS: dict[str, str] = {}
for _info in sorted(pkgutil.iter_modules(__path__), key=lambda m: m.name):
    _modulo = importlib.import_module(f"{__name__}.{_info.name}")
    _repetidas = TEXTOS.keys() & _modulo.TEXTOS.keys()
    if _repetidas:
        raise ValueError(f"textos repetidos en {_modulo.__name__}: {sorted(_repetidas)[:3]}")
    TEXTOS.update(_modulo.TEXTOS)
