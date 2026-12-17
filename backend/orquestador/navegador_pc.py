"""Pedidos de una sesión de Claude al Navegador de Colmena en la PC: mirar cualquier página, manejar solo las locales."""
from __future__ import annotations

import asyncio
import hmac
import logging
import math
import os
import re
import secrets
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit

from . import imagen_pc
from .canal_cli import SESION_RE, _con_control, _limpio, _respaldo, _texto_pc, nombre_sesion

log = logging.getLogger(__name__)

OPERACIONES = frozenset({"estado", "ir", "leer", "captura", "clic", "escribir", "tecla", "atras", "consola"})
OPS_MANEJO = frozenset({"ir", "clic", "escribir", "tecla", "atras"})
ERRORES_PC = frozenset({"sin_ventana", "frenado", "no_local", "password", "lectura_vieja", "sin_foco",
                        "sin_elemento", "invalido", "fallo_pc"})
# La PC espera la carga de un ir/atras hasta 15 s (TOPE_CARGA en navegador.rs); acá, más.
VENCE = {"ir": 25.0, "atras": 25.0, "leer": 15.0, "captura": 15.0}
VENCE_S = 10.0
INACTIVIDAD_DUENO_S = 120.0
LECTURA_VIDA_S = 300.0
CAPTURAS_MAX = 20
URL_MAX = 2048
TEXTO_ESCRIBIR_MAX = 4096
COORD_MAX = 20000
TEXTO_LECTURA_MAX = 20_000
ELEMENTOS_MAX = 300
NOMBRE_MAX = 200
CONSOLA_MAX = 50
CONSOLA_TEXTO_MAX = 500
TECLAS = frozenset({"Enter", "Backspace", "Tab", "Escape", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft",
                    "ArrowRight", "Home", "End", "PageUp", "PageDown"})
LECTURA_RE = re.compile(r"^[A-Za-z0-9-]{1,64}$")
HOSTS_LOCALES = frozenset({"localhost", "127.0.0.1", "::1"})
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")

MENSAJES = {
    "sin_pc": "La app de Colmena en la PC no está conectada.",
    "sin_ventana": "El Navegador de Colmena no está abierto en la PC.",
    "frenado": "Ando tocó Frenar en el Navegador: no manejes la página hasta que te lo pida.",
    "no_local": "Solo se maneja en páginas de localhost o 127.0.0.1; mirar (estado, leer, captura, consola) sí se puede.",
    "password": "Ese campo es de contraseña: no se escribe en él.",
    "lectura_vieja": "La lectura quedó vieja: leé la página de nuevo antes de tocar por número.",
    "sin_foco": "No hay un campo con el foco: tocá primero el campo donde escribir.",
    "sin_elemento": "Ese elemento ya no está en la página.",
    "ocupado": "Ocupado.",
    "en_curso": "Hay otro pedido en curso.",
    "vencido": "La PC no contestó a tiempo.",
    "invalido": "Pedido inválido.",
    "fallo_pc": "Falló algo en la PC.",
}


class NavegadorError(Exception):
    def __init__(self, codigo: str, mensaje: Optional[str] = None):
        self.codigo = codigo
        self.mensaje = mensaje or MENSAJES.get(codigo, codigo)
        super().__init__(self.mensaje)


def validar_url(url: object) -> str:
    """La URL tal cual si es http(s) con host y sin usuario ni clave; si no, ValueError."""
    if not isinstance(url, str):
        raise ValueError("url inválida")
    limpia = url.strip()
    if not limpia or len(limpia) > URL_MAX or _CONTROL.search(limpia):
        raise ValueError("url inválida")
    try:
        partes = urlsplit(limpia)
        partes.port  # noqa: B018 — valida el puerto
    except ValueError:
        raise ValueError("url inválida") from None
    if partes.scheme.lower() not in ("http", "https") or not partes.hostname:
        raise ValueError("solo se puede abrir http o https")
    if partes.username is not None or partes.password is not None or "%" in partes.netloc:
        raise ValueError("url inválida")
    return limpia


def es_url_local(url: object) -> bool:
    try:
        validar_url(url)
    except ValueError:
        return False
    return (urlsplit(url.strip()).hostname or "") in HOSTS_LOCALES


def url_auditoria(url: object) -> str:
    """Esquema, host y puerto: sin ruta, query ni fragmento, que pueden traer tokens."""
    if not isinstance(url, str):
        return ""
    try:
        p = urlsplit(url.strip())
        puerto = p.port
    except ValueError:
        return ""
    if not p.scheme or not p.netloc:
        return ""
    host = p.hostname or ""
    host = f"[{host}]" if ":" in host else host
    return f"{p.scheme}://{host}{f':{puerto}' if puerto else ''}"[:300]


def _numero(v: object, que: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not 0 <= v <= COORD_MAX:
        raise ValueError(f"{que} inválido")
    return v


def validar_args(op: str, args: object) -> dict:
    if op not in OPERACIONES:
        raise ValueError("operación desconocida")
    if not isinstance(args, dict):
        raise ValueError("argumentos inválidos")
    if op == "ir":
        return {"url": validar_url(args.get("url"))}
    if op == "clic":
        if "n" in args:
            n = args["n"]
            if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= ELEMENTOS_MAX:
                raise ValueError("número de elemento inválido")
            return {"n": n}
        if "x" not in args or "y" not in args:
            raise ValueError("clic necesita un número de elemento o x e y")
        return {"x": _numero(args["x"], "x"), "y": _numero(args["y"], "y")}
    if op == "escribir":
        t = args.get("texto")
        if not isinstance(t, str) or not t or len(t) > TEXTO_ESCRIBIR_MAX or _con_control(t):
            raise ValueError(f"el texto tiene que ser de una línea, sin caracteres de control y de hasta {TEXTO_ESCRIBIR_MAX}")
        return {"texto": t}
    if op == "tecla":
        if args.get("nombre") not in TECLAS:
            raise ValueError("tecla no permitida")
        return {"nombre": args["nombre"]}
    return {}


def _url_pc(v: object) -> str:
    if not isinstance(v, str) or len(v) > URL_MAX or _CONTROL.search(v):
        raise ValueError("url inválida en la respuesta de la PC")
    return v


def _texto_largo(v: object, maximo: int) -> str:
    """Texto de la página: conserva los saltos de línea y saca el resto de los caracteres de control."""
    if not isinstance(v, str):
        raise ValueError("texto inválido en la respuesta de la PC")
    return "".join(c for c in v if c == "\n" or not _con_control(c))[:maximo]


def _elementos(v: object) -> list:
    if not isinstance(v, list) or len(v) > ELEMENTOS_MAX:
        raise ValueError("elementos inválidos")
    lista = []
    for e in v:
        if not isinstance(e, dict) or not {"n", "rol", "nombre"} <= set(e) <= {"n", "rol", "nombre", "valor"}:
            raise ValueError("elemento inválido")
        n = e["n"]
        if isinstance(n, bool) or not isinstance(n, int) or n < 1:
            raise ValueError("elemento inválido")
        item = {"n": n, "rol": _texto_pc(e["rol"], 40), "nombre": _texto_pc(e["nombre"], NOMBRE_MAX, vacio=True)}
        if e.get("valor") is not None:
            item["valor"] = _texto_pc(e["valor"], NOMBRE_MAX, vacio=True)
        lista.append(item)
    return lista


def _mensajes(v: object) -> list:
    if not isinstance(v, list) or len(v) > CONSOLA_MAX:
        raise ValueError("consola inválida")
    lista = []
    for m in v:
        if not isinstance(m, dict) or set(m) != {"nivel", "texto"}:
            raise ValueError("mensaje de consola inválido")
        lista.append({"nivel": _texto_pc(m["nivel"], 20), "texto": _texto_largo(m["texto"], CONSOLA_TEXTO_MAX)})
    return lista


_EXTRA = {"estado": {"abierta"}, "leer": {"lectura", "texto", "elementos"}, "captura": {"imagen"},
          "consola": {"mensajes"}}


def validar_respuesta(op: str, resultado: object) -> dict:
    if op not in OPERACIONES or not isinstance(resultado, dict):
        raise ValueError("respuesta inválida")
    if "error" in resultado:
        if not set(resultado) <= {"error", "url", "titulo"} or resultado["error"] not in ERRORES_PC:
            raise ValueError("error desconocido")
        datos = {"error": resultado["error"]}
        if "url" in resultado:
            datos["url"] = _url_pc(resultado["url"])
        return datos
    if set(resultado) != {"url", "titulo"} | _EXTRA.get(op, set()):
        raise ValueError("respuesta inválida")
    datos = {"url": _url_pc(resultado["url"]), "titulo": _texto_pc(resultado["titulo"], 300, vacio=True)}
    if op == "estado":
        if not isinstance(resultado["abierta"], bool):
            raise ValueError("estado inválido")
        datos["abierta"] = resultado["abierta"]
    elif op == "leer":
        if not isinstance(resultado["lectura"], str) or not LECTURA_RE.fullmatch(resultado["lectura"]):
            raise ValueError("lectura inválida")
        datos.update(lectura=resultado["lectura"], texto=_texto_largo(resultado["texto"], TEXTO_LECTURA_MAX),
                     elementos=_elementos(resultado["elementos"]))
    elif op == "captura":
        datos["imagen"] = imagen_pc.decodificar_imagen(resultado["imagen"])
    elif op == "consola":
        datos["mensajes"] = _mensajes(resultado["mensajes"])
    return datos


def guardar_captura(base: Path, imagen: imagen_pc.Imagen) -> Path:
    """Guarda la captura en `<base>/navegador-capturas` (solo el usuario) y deja las últimas CAPTURAS_MAX."""
    carpeta = Path(base) / "navegador-capturas"
    carpeta.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(carpeta, 0o700)
    ruta = carpeta / f"cap-{time.time_ns():020d}-{secrets.token_hex(4)}.{imagen.extension}"
    fd = os.open(ruta, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(imagen.datos)
    viejas = sorted(carpeta.glob("cap-*"), key=lambda p: p.name)
    for p in viejas:
        if len(viejas) <= CAPTURAS_MAX:
            break
        if p != ruta:
            p.unlink(missing_ok=True)
            viejas = [v for v in viejas if v != p]
    return ruta


class _Pedido:
    def __init__(self, pid: str, token: str, device: str, sesion: str, op: str, fut: asyncio.Future, nombre: str):
        self.pid, self.token, self.device, self.sesion, self.op, self.fut = pid, token, device, sesion, op, fut
        self.nombre = nombre
        self.usado = False


def _ahora() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class NavegadorStore:
    """Un pedido de mirar y uno de manejo a la vez; el manejo tiene dueño (la última sesión que manejó)."""

    def __init__(self, ofrecer: Callable[[object, tuple], None], auditar: Callable[[dict], None],
                 guardar_captura: Callable[[imagen_pc.Imagen], Path], clock: Callable[[], float] = time.monotonic,
                 token: Callable[[], str] = lambda: secrets.token_urlsafe(24)):
        self._ofrecer = ofrecer
        self._auditar = auditar
        self._guardar_captura = guardar_captura
        self._clock = clock
        self._token = token
        self._pcs: list[tuple[str, object]] = []
        self._pend_mirar: Optional[_Pedido] = None
        self._pend_manejo: Optional[_Pedido] = None
        self._dueno: Optional[list] = None  # [sesion, nombre, ultima_actividad]
        self._url: Optional[str] = None
        self._lecturas: dict[str, tuple[str, float]] = {}

    def pc_conectada(self, device: str, cola: object) -> None:
        if (device, cola) not in self._pcs:
            self._pcs.append((device, cola))

    def pc_desconectada(self, device: str, cola: object) -> None:
        self._pcs = [p for p in self._pcs if p != (device, cola)]
        if not self._pcs:
            self._dueno = None
            self._url = None
            self._lecturas.clear()
        for p in (self._pend_mirar, self._pend_manejo):
            if p and p.device == device and not any(d == device for d, _ in self._pcs) and not p.fut.done():
                p.fut.set_exception(NavegadorError("sin_pc"))

    def pc_objetivo(self) -> Optional[str]:
        return self._pcs[-1][0] if self._pcs else None

    def dueno(self) -> Optional[tuple[str, str]]:
        self._expirar()
        return (self._dueno[0], self._dueno[1]) if self._dueno else None

    def op_de(self, pid: str) -> Optional[str]:
        p = self._buscar(pid)
        return p.op if p and not p.usado else None

    def frenar(self, device: str) -> bool:
        if device != self.pc_objetivo():
            return False
        p = self._pend_manejo
        if p and not p.fut.done():
            p.fut.set_exception(NavegadorError("frenado"))
        self._dueno = None
        return True

    def resolver(self, pid: str, device: str, token: str, resultado: object) -> bool:
        p = self._buscar(pid)
        if (p is None or p.usado or p.fut.done() or p.device != device
                or not isinstance(token, str)
                or not hmac.compare_digest(p.token.encode(), token.encode())):
            return False
        p.usado = True
        try:
            datos = validar_respuesta(p.op, resultado)
        except ValueError as e:
            log.info("navegador: respuesta inválida de la PC para %s: %s", p.op, e)
            p.fut.set_exception(NavegadorError("fallo_pc"))
            return True
        if "url" in datos:
            self._url = datos["url"] if datos.get("abierta", True) else None
        if "error" in datos:
            p.fut.set_exception(NavegadorError(datos["error"]))
        else:
            p.fut.set_result(datos)
        return True

    async def pedir(self, sesion: str, nombre: str, op: str, args: dict) -> dict:
        if op not in OPERACIONES or not isinstance(sesion, str) or not SESION_RE.fullmatch(sesion):
            raise NavegadorError("invalido")
        nombre = _limpio(nombre) or _respaldo(sesion)
        device = self.pc_objetivo()
        if device is None:
            raise NavegadorError("sin_pc")
        if op not in OPS_MANEJO:
            datos = await self._ida_y_vuelta(device, sesion, nombre, op, dict(args))
            return self._exito(sesion, op, datos)
        self._expirar()
        if self._pend_manejo is not None:
            if self._pend_manejo.sesion != sesion:
                raise NavegadorError("ocupado", f"Ocupado por {self._pend_manejo.nombre}.")
            raise NavegadorError("en_curso")
        if self._dueno and self._dueno[0] != sesion:
            raise NavegadorError("ocupado", f"Ocupado por {self._dueno[1]}: está manejando la página.")
        if op == "ir" and not es_url_local(args.get("url")):
            raise NavegadorError("no_local")
        if (op != "ir" and self._url is None) or self._pagina_bloquea(op):
            # Sin página conocida, o la conocida es externa pero Ando pudo haber navegado: se pregunta.
            estado = await self._ida_y_vuelta(device, sesion, nombre, "estado", {})
            if not estado["abierta"] and op != "ir":
                raise NavegadorError("sin_ventana")
        args = self._preparar_manejo(sesion, op, dict(args))
        try:
            datos = await self._ida_y_vuelta(device, sesion, nombre, op, args)
        except NavegadorError as e:
            self._despues_de_manejar(sesion, nombre, op, e.codigo)
            raise
        self._despues_de_manejar(sesion, nombre, op, "ok", datos.get("url"))
        return datos

    def _pagina_bloquea(self, op: str) -> bool:
        """La última página conocida no deja manejar (None cuenta como permitida para `ir`)."""
        actual = self._url
        if op == "ir":
            return actual is not None and actual != "about:blank" and not es_url_local(actual)
        return not es_url_local(actual)

    def _preparar_manejo(self, sesion: str, op: str, args: dict) -> dict:
        if (op == "ir" and not es_url_local(args.get("url"))) or self._pagina_bloquea(op):
            raise NavegadorError("no_local")
        if op == "clic" and "n" in args:
            lectura = self._lecturas.get(sesion)
            if lectura is None or self._clock() - lectura[1] > LECTURA_VIDA_S:
                self._lecturas.pop(sesion, None)
                raise NavegadorError("lectura_vieja")
            args["lectura"] = lectura[0]
        return args

    def _despues_de_manejar(self, sesion: str, nombre: str, op: str, resultado: str, url: Optional[str] = None) -> None:
        if resultado in ("frenado", "sin_pc"):
            self._dueno = None
        elif self._pcs:
            self._dueno = [sesion, nombre, self._clock()]
        if resultado == "lectura_vieja":
            self._lecturas.pop(sesion, None)
        if resultado in ("ok", "frenado", "no_local", "password", "lectura_vieja", "sin_foco", "sin_elemento",
                         "fallo_pc", "vencido"):
            try:
                self._auditar({"ts": _ahora(), "accion": f"navegador_{op}", "url": url_auditoria(url or self._url),
                               "sesion": sesion, "resultado": resultado})
            except Exception:
                log.exception("navegador: no pude auditar")

    def _exito(self, sesion: str, op: str, datos: dict) -> dict:
        if op == "leer":
            self._lecturas = {k: v for k, v in self._lecturas.items() if self._clock() - v[1] <= LECTURA_VIDA_S}
            self._lecturas[sesion] = (datos["lectura"], self._clock())
            return {k: v for k, v in datos.items() if k != "lectura"}
        if op == "captura":
            try:
                ruta = self._guardar_captura(datos["imagen"])
            except OSError:
                log.exception("navegador: no pude guardar la captura")
                raise NavegadorError("fallo_pc", "No pude guardar la captura en la notebook.") from None
            return {"url": datos["url"], "titulo": datos["titulo"], "ruta": str(ruta)}
        return datos

    def _buscar(self, pid: str) -> Optional[_Pedido]:
        for p in (self._pend_mirar, self._pend_manejo):
            if p and p.pid == pid:
                return p
        return None

    def _expirar(self) -> None:
        d = self._dueno
        if d is None:
            return
        if self._pend_manejo and self._pend_manejo.sesion == d[0]:
            d[2] = self._clock()
        elif self._clock() - d[2] > INACTIVIDAD_DUENO_S:
            self._dueno = None

    async def _ida_y_vuelta(self, device: str, sesion: str, nombre: str, op: str, args: dict) -> dict:
        manejo = op in OPS_MANEJO
        actual = self._pend_manejo if manejo else self._pend_mirar
        if actual is not None:
            if actual.sesion != sesion:
                raise NavegadorError("ocupado", f"Ocupado por {actual.nombre}.")
            raise NavegadorError("en_curso")
        pid = secrets.token_urlsafe(12)
        token = self._token()
        p = _Pedido(pid, token, device, sesion, op, asyncio.get_running_loop().create_future(), nombre)
        if manejo:
            self._pend_manejo = p
        else:
            self._pend_mirar = p
        self._ofrecer(self._pcs[-1][1], ("navegador", {"id": pid, "token": token, "op": op, "args": args,
                                                       "sesion": nombre}))
        try:
            return await asyncio.wait_for(p.fut, VENCE.get(op, VENCE_S))
        except asyncio.TimeoutError:
            raise NavegadorError("vencido") from None
        finally:
            if self._pend_manejo is p:
                self._pend_manejo = None
            if self._pend_mirar is p:
                self._pend_mirar = None


def _error(codigo: str, mensaje: Optional[str] = None) -> dict:
    return {"ok": False, "error": codigo, "mensaje": mensaje or MENSAJES.get(codigo, codigo)}


def crear_manejador(store: NavegadorStore, tablero: Callable[[], Optional[dict]]):
    async def manejar(msg: dict) -> dict:
        op, sesion, args = msg.get("op"), msg.get("sesion"), msg.get("args", {})
        try:
            if not isinstance(op, str) or op not in OPERACIONES:
                raise ValueError("operación desconocida")
            if not isinstance(sesion, str) or not SESION_RE.fullmatch(sesion):
                raise ValueError("sesión inválida")
            args = validar_args(op, args)
            datos = await store.pedir(sesion, nombre_sesion(tablero(), sesion), op, args)
        except NavegadorError as e:
            return _error(e.codigo, e.mensaje)
        except ValueError as e:
            return _error("invalido", str(e) or None)
        return {"ok": True, "datos": datos}

    return manejar
