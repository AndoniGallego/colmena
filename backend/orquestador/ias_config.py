"""Qué IA hace cada trabajo (Obrera, Revisor, Reunión, MRs, Memorias) y con qué modelo. Vive en data/ias.json."""
import json
from pathlib import Path
from typing import Optional

from . import motores
from .almacen import leer_json, private_write
from .claude_cli import modelo_valido
from .dominio import TraspasoError

TRABAJOS = ("obrera", "revisor", "reunion", "mrs", "memorias")
_TEXTO = ("claude", "codex", "gemini")
PERMITIDAS = {
    "obrera": ("cursor", "codex", "gemini", "claude"),
    "revisor": ("claude", "cursor", "codex", "gemini"),
    "reunion": _TEXTO,
    "mrs": _TEXTO,
    "memorias": _TEXTO,
}
DEFECTO = {t: {"ia": "claude", "modelo": ""} for t in TRABAJOS}
DEFECTO["obrera"] = {"ia": "cursor", "modelo": ""}
MODELOS_SUGERIDOS = {"claude": ["haiku", "sonnet", "opus"], "cursor": [], "codex": ["gpt-5-codex", "gpt-5"],
                     "gemini": ["gemini-2.5-pro", "gemini-2.5-flash"]}
ARCHIVO = "ias.json"
CONTEXTO_SOPORTA = {"claude": ("avisa", "compacta"), "codex": ("compacta",), "gemini": (), "cursor": ()}
UMBRAL_MIN, UMBRAL_MAX = 10, 90


def _umbral(valor):
    if valor is None or valor == "":
        return None
    if isinstance(valor, bool) or not isinstance(valor, int) or not UMBRAL_MIN <= valor <= UMBRAL_MAX:
        raise ValueError(valor)
    return valor


def _contexto_de(crudo, ia: str) -> dict:
    """Lo guardado para `ia`, normalizado; cualquier valor roto o fuera de rango vuelve a vacío."""
    guardado = crudo.get(ia) if isinstance(crudo, dict) else None
    guardado = guardado if isinstance(guardado, dict) else {}
    salida = {}
    for clave in CONTEXTO_SOPORTA.get(ia, ()):
        try:
            salida[clave] = _umbral(guardado.get(clave))
        except ValueError:
            salida[clave] = None
    if salida.get("avisa") is not None and salida.get("compacta") is not None and salida["avisa"] >= salida["compacta"]:
        salida["avisa"] = salida["compacta"] = None
    return salida


def contexto_guardado(directorio: Path, ia: str) -> dict:
    """Los umbrales de `ia` en `<directorio>/ias.json`, sin errores: los usa también el guardián."""
    d = leer_json(Path(directorio) / ARCHIVO, dict)
    return _contexto_de((d or {}).get("contexto"), ia)


def _valida(trabajo: str, valor) -> bool:
    return (trabajo in PERMITIDAS and isinstance(valor, dict) and valor.get("ia") in PERMITIDAS[trabajo]
            and (trabajo != "obrera" or motores.motor(valor["ia"]).aislamiento)
            and modelo_valido(valor.get("modelo", ""), vacio_ok=True))


class IasConfig:
    def __init__(self, directorio: Path, *, buscar=motores.buscar, logueada=motores.logueada):
        self.ruta = Path(directorio) / ARCHIVO
        self._buscar = buscar
        self._logueada = logueada

    def _crudo(self) -> dict:
        d = leer_json(self.ruta, dict)
        return d if isinstance(d, dict) else {}

    def trabajos(self) -> dict[str, dict]:
        guardado = self._crudo().get("trabajos")
        guardado = guardado if isinstance(guardado, dict) else {}
        salida = {}
        for t in TRABAJOS:
            v = guardado.get(t)
            salida[t] = ({"ia": v["ia"], "modelo": v.get("modelo", "")} if _valida(t, v) else dict(DEFECTO[t]))
        return salida

    def de(self, trabajo: str) -> tuple[str, str]:
        v = self.trabajos()[trabajo]
        return v["ia"], v["modelo"]

    def contexto(self, ia: str) -> dict:
        return _contexto_de(self._crudo().get("contexto"), ia)

    def _contexto_nuevo(self, contexto: dict) -> dict:
        if not isinstance(contexto, dict):
            raise TraspasoError(400, "El contexto va como un objeto por IA")
        nuevo = {ia: self.contexto(ia) for ia in motores.IAS}
        for ia, valores in contexto.items():
            if ia not in motores.IAS:
                raise TraspasoError(400, "No conozco esa IA")
            if not isinstance(valores, dict):
                raise TraspasoError(400, "El umbral va de 10 a 90")
            for clave, valor in valores.items():
                if clave not in CONTEXTO_SOPORTA[ia]:
                    raise TraspasoError(400, f"{motores.motor(ia).nombre} no deja configurar el contexto desde Colmena")
                try:
                    nuevo[ia][clave] = _umbral(valor)
                except ValueError:
                    raise TraspasoError(400, "El umbral va de 10 a 90") from None
            n = nuevo[ia]
            if n.get("avisa") is not None and n.get("compacta") is not None and n["avisa"] >= n["compacta"]:
                raise TraspasoError(400, "«Avisa al» tiene que ser menor que «compacta al»")
        return nuevo

    def guardar(self, trabajos: Optional[dict], contexto: Optional[dict] = None) -> dict:
        if trabajos is None and contexto is not None:
            trabajos = {}
        if not isinstance(trabajos, dict):
            raise TraspasoError(400, "Trabajo desconocido")
        nuevo_contexto = self._contexto_nuevo(contexto) if contexto is not None else None
        actuales = self.trabajos()
        nuevos = dict(actuales)
        for t, v in trabajos.items():
            if t not in PERMITIDAS:
                raise TraspasoError(400, "Trabajo desconocido")
            if not isinstance(v, dict) or v.get("ia") not in PERMITIDAS[t]:
                raise TraspasoError(400, "Esa IA no sirve para ese trabajo")
            modelo = v.get("modelo", "")
            if not modelo_valido(modelo, vacio_ok=True):
                raise TraspasoError(400, "Ese modelo no sirve")
            nuevo = {"ia": v["ia"], "modelo": modelo}
            if nuevo != actuales[t]:
                self._puede(t, v["ia"])
            nuevos[t] = nuevo
        datos = {**self._crudo(), "v": 1, "trabajos": nuevos}
        if nuevo_contexto is not None:
            datos["contexto"] = nuevo_contexto
        private_write(self.ruta, json.dumps(datos, ensure_ascii=False, indent=2))
        return self.estado()

    def _puede(self, trabajo: str, ia: str) -> None:
        m = motores.motor(ia)
        if not self._buscar(ia):
            raise TraspasoError(400, f"{m.nombre} no está instalada en la notebook")
        if trabajo == "obrera" and not m.aislamiento:
            raise TraspasoError(400, f"{m.nombre} no tiene aislamiento en la notebook: no la uso para Obreras")

    def estado(self) -> dict:
        ias = [{"id": m.id, "nombre": m.nombre, "instalada": bool(self._buscar(m.id)),
                "logueada": self._logueada(m.id), "obrera": m.aislamiento, "probada": m.probada,
                "contexto_soporta": list(CONTEXTO_SOPORTA[m.id])}
               for m in (motores.motor(i) for i in motores.IAS)]
        return {"trabajos": self.trabajos(), "ias": ias, "modelos": MODELOS_SUGERIDOS,
                "contexto": {i: self.contexto(i) for i in motores.IAS}}
