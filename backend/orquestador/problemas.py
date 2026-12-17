"""Problemas que una sesión reporta con `colmena_reportar_problema`: archivo que falta, credencial que no anda,
herramienta que falla sin dar error, entorno roto. Persisten en `problemas.json` (escritura atómica privada).

El detalle lo escribe una sesión: se guarda como texto plano sin caracteres de control y la UI lo muestra escapado.
"""
import json
import re
import secrets
import time
from pathlib import Path
from typing import Callable, Optional

from .almacen import leer_json, private_write
from .redaccion import redactar

ARCHIVO = "problemas.json"
TIPOS = ("falta_archivo", "credencial", "herramienta", "entorno", "otro")
ETIQUETAS = {"falta_archivo": "Falta un archivo", "credencial": "Credencial", "herramienta": "Herramienta",
             "entorno": "Entorno", "otro": "Otro"}
MAX_DETALLE = 400
VENTANA_DEDUPE = 600
TOPE_POR_HORA = 10
VENTANA_TOPE = 3600
MAX_ITEMS = 200
ID_RE = re.compile(r"^[a-f0-9]{32}$")
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f]")


class ProblemaError(Exception):
    def __init__(self, codigo: str, mensaje: str, reintentar_en: int = 0) -> None:
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje
        self.reintentar_en = reintentar_en


def limpiar_detalle(detalle) -> str:
    if not isinstance(detalle, str):
        raise ProblemaError("argumentos_invalidos", "`detalle` tiene que ser un texto.")
    t = " ".join(_CONTROL.sub(" ", detalle).split())
    if not t or len(detalle) > MAX_DETALLE:
        raise ProblemaError("argumentos_invalidos", f"`detalle` tiene que ser un texto de 1 a {MAX_DETALLE} caracteres.")
    return redactar(t)[:MAX_DETALLE]


def _limpio(raw) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    iid, ts, ultimo = raw.get("id"), raw.get("ts"), raw.get("ultimo")
    if not (isinstance(iid, str) and ID_RE.match(iid)) or raw.get("tipo") not in TIPOS:
        return None
    if not all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in (ts, ultimo)):
        return None
    rep = raw.get("repeticiones")
    return {"id": iid, "sesion_id": str(raw.get("sesion_id") or "")[:80], "nombre": str(raw.get("nombre") or "")[:120],
            "tipo": raw["tipo"], "detalle": _CONTROL.sub(" ", str(raw.get("detalle") or ""))[:MAX_DETALLE],
            "ts": int(ts), "ultimo": int(ultimo),
            "repeticiones": rep if isinstance(rep, int) and not isinstance(rep, bool) and rep > 0 else 1,
            "visto": raw.get("visto") is True}


class ProblemasStore:
    def __init__(self, directory: Path, wall: Callable[[], float] = time.time) -> None:
        self.path = directory / ARCHIVO
        self.wall = wall
        self.items: list[dict] = []
        data = leer_json(self.path, dict, tragar_oserror=True)
        for raw in (data or {}).get("items", []) if isinstance((data or {}).get("items", []), list) else []:
            item = _limpio(raw)
            if item:
                self.items.append(item)

    def _guardar(self) -> None:
        private_write(self.path, json.dumps({"items": self.items}, ensure_ascii=False))

    def listar(self) -> list[dict]:
        return sorted((dict(i) for i in self.items), key=lambda i: i["ultimo"], reverse=True)

    def reportar(self, sesion_id: str, nombre: str, tipo: str, detalle) -> tuple[dict, bool]:
        """(problema, nuevo). Mismo sesión+tipo+detalle en 10 min: cuenta una repetición y no es nuevo."""
        if tipo not in TIPOS:
            raise ProblemaError("argumentos_invalidos", f"`tipo` tiene que ser uno de: {', '.join(TIPOS)}.")
        texto = limpiar_detalle(detalle)
        ahora = int(self.wall())
        for i in self.items:
            if (i["sesion_id"], i["tipo"], i["detalle"]) == (sesion_id, tipo, texto) \
                    and ahora - i["ultimo"] < VENTANA_DEDUPE:
                i["repeticiones"] += 1
                i["ultimo"] = ahora
                i["visto"] = False
                self._guardar()
                return dict(i), False
        recientes = sorted(i["ts"] for i in self.items if i["sesion_id"] == sesion_id and ahora - i["ts"] < VENTANA_TOPE)
        if len(recientes) >= TOPE_POR_HORA:
            falta = max(1, VENTANA_TOPE - (ahora - recientes[0]))
            raise ProblemaError("tope_alcanzado", f"Ya reportaste {TOPE_POR_HORA} problemas en la última hora; "
                                "esperá antes de reportar otro.", falta)
        item = {"id": secrets.token_hex(16), "sesion_id": sesion_id[:80], "nombre": (nombre or sesion_id)[:120],
                "tipo": tipo, "detalle": texto, "ts": ahora, "ultimo": ahora, "repeticiones": 1, "visto": False}
        self.items.append(item)
        if len(self.items) > MAX_ITEMS:
            self.items.sort(key=lambda i: i["ultimo"])
            del self.items[:len(self.items) - MAX_ITEMS]
        self._guardar()
        return dict(item), True

    def marcar_visto(self, iid: str) -> Optional[dict]:
        for i in self.items:
            if i["id"] == iid:
                i["visto"] = True
                self._guardar()
                return dict(i)
        return None

    def marcar_todos_vistos(self, sesion_id: Optional[str] = None) -> int:
        n = 0
        for i in self.items:
            if not i["visto"] and sesion_id in (None, i["sesion_id"]):
                i["visto"] = True
                n += 1
        if n:
            self._guardar()
        return n

    def borrar(self, iid: str) -> bool:
        antes = len(self.items)
        self.items = [i for i in self.items if i["id"] != iid]
        if len(self.items) != antes:
            self._guardar()
            return True
        return False

    def borrar_vistos(self, sesion_id: Optional[str] = None) -> int:
        antes = len(self.items)
        self.items = [i for i in self.items if not (i["visto"] and sesion_id in (None, i["sesion_id"]))]
        if len(self.items) != antes:
            self._guardar()
        return antes - len(self.items)
