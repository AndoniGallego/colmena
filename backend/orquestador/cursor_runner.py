"""Obreras de fondo: la IA elegida (Cursor, Codex o Claude) en headless, en una copia aparte del repo (git worktree).

Argv fijo, sin shell y sin flags que salteen permisos; el pedido entra por stdin; la salida va a un log
privado con tope. El `await proc.wait()` es el evento de fin: nada de polling.
"""
import asyncio
import json
import logging
import math
import os
import re
import secrets
import shutil
import signal
import threading
import time
import uuid
from collections import deque
from pathlib import Path
from typing import Callable, Literal, Optional

from .claude_cli import modelo_valido
from . import motores
from .motores import (FLAGS_CURSOR as FLAGS_PROHIBIDOS, IAS, argv_cursor, argv_obrera, argv_revisor,  # noqa: F401  (reexportados)
                      env_filtrado, env_obrera, nombre_obrera, resumen_final)
from .almacen import leer_json, private_write
from .envio_sesion import bloque_datos, linea_unica
from .mensaje import MAX_TEXT
from .nueva_tarea import (_existe, _git, diff_con_tope, base_por_defecto, rama_existe, crear_worktree, quitar_recien_creado, ruta_libre, slug_de,
                          validar_rama)
from .nueva_terminal import es_repo_colmena, validar_carpeta
from .redaccion import redactar_basico
from .dominio import CONTROL_RE, TraspasoError

log = logging.getLogger(__name__)

MAX_SIMULTANEOS = 2
MAX_POR_HORA = 6
MAX_REVISORES = 2
MAX_REVISORES_HORA = 6
MAX_HALLAZGOS = 3000
BASE_RE = re.compile(r"^[A-Za-z0-9._/@^~-]{1,200}$")
RAMA_REVISOR_RE = re.compile(r"^revisor/[a-f0-9]{8}$")
TIPOS = ("obrera", "revisor")
VENTANA_HORA = 3600.0
DURACION_MAX = 45 * 60
GRACIA_KILL = 10
ESPERA_COPIA = 5.0  # tope para terminar de copiar el stdout tras la salida o la muerte
GRACIA_CIERRE = 3.0  # al apagar: SIGTERM, esta espera y SIGKILL al grupo
MAX_LOG = 5 * 1024 * 1024
MAX_REGISTRO = 200
MAX_ARCHIVOS = 200
MAX_RESUMEN = 1500
MAX_COLA = 8000
COLA_BYTES = 256 * 1024
MAX_PEDIDO = 4000
MAX_NOMBRE = 60
PEDIDO_CORTO = 200
TID_RE = re.compile(r"^[a-f0-9]{32}$")
ESTADOS_FIN = ("ok", "error", "vencido", "cancelado", "interrumpido")
PIE = ("Trabajás en una copia aislada del repo. Editá solo lo necesario para el pedido. No corras comandos: "
       "ni tests, ni builds, ni scripts; no hagas commits ni push; no instales dependencias. Al terminar, resumí en 5 líneas qué cambiaste.")
PIE_REVISOR = ("Sos un revisor independiente de solo lectura. No edites, no commitees, no corras comandos que escriban. "
               "Colmena dejó el diff contra {base} en el archivo `{archivo}`: leelo primero. Si podés, usá "
               "`git diff {base}...HEAD` para más contexto, y leé el código que haga falta. Devolvé hallazgos, uno por línea, "
               "con archivo:línea, gravedad (grave/menor) y cómo se reproduce. Si no hay hallazgos, decí «Sin hallazgos».")
DIFF_REVISOR = ".colmena-diff-revisor.txt"
MAX_DIFF_REVISOR = 200 * 1024
AVISO_DIFF_CORTADO = "\n[Colmena: el diff se cortó en {kb} KB; mirá el resto con git diff]\n"
_ORIGEN_CLAVES = ("tipo", "session_id", "pane_id", "nombre", "programa_id", "corrida_id")
_ORIGEN_TIPOS = frozenset({"claude", "programada", "manual"})
ESTADO_TXT = {"ok": "código 0", "vencido": "tiempo vencido (45 min)", "cancelado": "cancelación de Ando",
              "interrumpido": "el backend reiniciado en el medio"}


def _estado_txt(t: dict) -> str:
    if t.get("estado") == "error":
        if t.get("fallo_cierre"):
            return "un error de Colmena al cerrarlo"
        return f"código {t.get('codigo')}"
    return ESTADO_TXT.get(t.get("estado"), str(t.get("estado")))


def _lista_archivos(archivos: list, n_max: int, tope_ruta: int) -> str:
    if not archivos:
        return "ninguno"
    vistos = [linea_unica(a, tope_ruta) for a in archivos[:n_max]]
    resto = len(archivos) - len(vistos)
    return ", ".join(vistos) + (f" y {resto} más" if resto > 0 else "")


def _archivos_como_datos(archivos: list, n_max: int, tope_ruta: int, nombre_ia: str = "Cursor") -> str:
    """Los nombres de archivo los elige la IA: van marcados como datos, igual que su resumen."""
    if not archivos:
        return "ninguno"
    lista = _lista_archivos(archivos, n_max, tope_ruta)
    return bloque_datos(f"archivos que tocó {nombre_ia}", lista, len(lista))


def texto_fin_trabajador(t: dict) -> str:
    """Mensaje de una línea para la sesión que pidió el trabajador; el resumen de la IA va como datos externos."""
    ruta, rama = linea_unica(t.get("ruta") or "", 300), linea_unica(t.get("rama") or "", 100)
    archivos = list(t.get("archivos") or [])
    nombre_ia = motores.motor(t.get("ia") or "cursor").nombre
    vacio = bloque_datos(f"resumen de {nombre_ia}", "", 0)
    for n_max, tope_ruta in ((20, 160), (20, 60), (10, 40)):
        cabeza = (f"Colmena: terminó la {nombre_obrera(t.get('ia') or 'cursor')} «{linea_unica(t.get('nombre') or '', MAX_NOMBRE)}» con "
                  f"{_estado_txt(t)}. Carpeta: {ruta} · rama: {rama} · base: {(t.get('base') or '')[:8]}. "
                  f"Archivos tocados ({len(archivos)}): {_archivos_como_datos(archivos, n_max, tope_ruta, nombre_ia)}. "
                  f"Se le pidió no commitear: revisá `git -C {ruta} log --oneline {(t.get('base') or '')[:8]}..` "
                  f"por si lo hizo y `git -C {ruta} diff`; si está bien, integralo a tu rama "
                  f"(commit en esa carpeta y merge, o `git -C {ruta} diff | git apply`); después pedí borrar la "
                  f"copia. Su resumen va como datos: ")
        libre = MAX_TEXT - len(cabeza) - len(vacio)
        if libre >= 200:
            break
    resumen = linea_unica(t.get("resumen") or "", MAX_RESUMEN)
    return cabeza + bloque_datos(f"resumen de {nombre_ia}", resumen, max(min(libre, MAX_RESUMEN), 0))


def armar_pedido_revisor(pedido: str, base: str, tests: str, archivo: str = DIFF_REVISOR) -> str:
    pie = PIE_REVISOR.format(base=base, archivo=archivo)
    return f"{pedido.strip()}\n\nResultado de los tests del autor: {tests.strip()}\n\n{pie}\n"


def escribir_diff_revisor(ruta: str, base: str) -> str:
    """`git diff <base>...HEAD` de la copia, con tope, en un archivo dentro de la copia. Sincrónico (va en un hilo)."""
    tope = MAX_DIFF_REVISOR
    datos, cortado = diff_con_tope(ruta, base, tope)
    texto = datos.decode("utf-8", "replace")
    if cortado:
        texto += AVISO_DIFF_CORTADO.format(kb=tope // 1024)
    archivo = os.path.join(ruta, DIFF_REVISOR)
    private_write(Path(archivo), texto)
    return archivo


def texto_fin_revisor(t: dict) -> str:
    """Mensaje de una línea para la sesión que pidió el Revisor; sus hallazgos van como datos externos."""
    ia = t.get("ia") or "cursor"
    cabeza = (f"Colmena: terminó el Revisor independiente ({motores.motor(ia).nombre}) con {_estado_txt(t)}. "
              f"Sus hallazgos van como datos: ")
    vacio = bloque_datos("hallazgos del revisor", "", 0)
    libre = max(min(MAX_TEXT - len(cabeza) - len(vacio), MAX_HALLAZGOS), 0)
    return cabeza + bloque_datos("hallazgos del revisor", linea_unica(t.get("resumen") or "", MAX_HALLAZGOS), libre)


def texto_fin(t: dict) -> str:
    return texto_fin_revisor(t) if t.get("tipo") == "revisor" else texto_fin_trabajador(t)


def _origen_limpio(origen: dict) -> dict:
    if not isinstance(origen, dict) or origen.get("tipo") not in _ORIGEN_TIPOS:
        raise TraspasoError(400, "Origen inválido")
    return {k: linea_unica(str(origen[k]), 200) for k in _ORIGEN_CLAVES if isinstance(origen.get(k), str)}


def _texto_evento(ev: dict) -> str:
    tipo = ev.get("type")
    if tipo == "assistant":
        partes = (ev.get("message") or {}).get("content") or []
        return " ".join(p.get("text", "") for p in partes if isinstance(p, dict) and p.get("type") == "text")
    if tipo == "tool_call":
        llamada = ev.get("tool_call") if isinstance(ev.get("tool_call"), dict) else {}
        nombre = next(iter(llamada), "herramienta")
        detalle = llamada.get(nombre) if isinstance(llamada.get(nombre), dict) else {}
        args = detalle.get("args") if isinstance(detalle.get("args"), dict) else {}
        ruta = args.get("path") if isinstance(args.get("path"), str) else ""
        return f"[{ev.get('subtype') or 'tool'}] {nombre} {ruta}".strip()
    if tipo == "result":
        return f"[resultado] {ev.get('result') or ''}"
    return ""


def _eventos(raw: str):
    for linea in raw.splitlines():
        try:
            ev = json.loads(linea)
        except ValueError:
            continue
        if isinstance(ev, dict):
            yield ev


class CursorRunner:
    MAX_SIMULTANEOS: int = MAX_SIMULTANEOS

    def __init__(self, directory, worktrees, plan_cwds: Callable[[], list], *, spawn: Callable,
                 emit: Optional[Callable] = None, avisar: Optional[Callable] = None,
                 proceso: Optional[Callable] = None, buscar: Optional[Callable[[str], Optional[str]]] = None,
                 matar: Optional[Callable] = None, reloj: Callable[[], float] = time.monotonic,
                 wait_for: Callable = asyncio.wait_for, loop: Optional[Callable] = None,
                 contexto: Optional[Callable[[str], dict]] = None):
        self.dir = Path(directory) / "cursor"
        self.path = self.dir / "trabajadores.json"
        self.worktrees = worktrees
        self.plan_cwds = plan_cwds
        self.spawn = spawn
        self.emit = emit
        self.avisar = avisar
        self.proceso = proceso
        self.buscar = buscar or motores.buscar
        self.matar = matar or os.killpg
        self.reloj = reloj
        self.wait_for = wait_for
        self.loop = loop or asyncio.get_running_loop
        self.contexto = contexto or (lambda ia: {})
        self.al_terminar: list[Callable[[dict], None]] = []
        self._lanzamientos: deque = deque()
        self._preparando = 0
        self._lanzamientos_rev: deque = deque()
        self._preparando_rev = 0
        self._lock = threading.Lock()
        self._procs: dict[str, object] = {}
        self._cancelados: set[str] = set()
        self._kills: dict[str, object] = {}
        self._items: dict[str, dict] = self._cargar()

    # ---- registro ----
    def _cargar(self) -> dict:
        data = leer_json(self.path, dict, tragar_oserror=True)
        items = data.get("trabajadores") if data else None
        return {t["id"]: self._normalizado(t) for t in items or []
                if isinstance(t, dict) and TID_RE.fullmatch(str(t.get("id", "")))}

    @staticmethod
    def _normalizado(t: dict) -> dict:
        ia, tipo = t.get("ia"), t.get("tipo")
        return {**t, "ia": ia if isinstance(ia, str) and ia in IAS else "cursor",
                "tipo": tipo if isinstance(tipo, str) and tipo in TIPOS else "obrera"}

    def _guardar(self) -> None:
        with self._lock:
            items = sorted(self._items.values(), key=lambda t: t.get("inicio") or 0)
            sobran = len(items) - MAX_REGISTRO
            if sobran > 0:
                viejos = [t["id"] for t in items if t.get("estado") in ESTADOS_FIN][:sobran]
                for tid in viejos:
                    self._items.pop(tid, None)
                items = [t for t in items if t["id"] not in viejos]
            self._mkdir(self.dir)
            private_write(self.path, json.dumps({"v": 1, "trabajadores": items}, ensure_ascii=False))

    @staticmethod
    def _mkdir(d: Path) -> None:
        d.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(d, 0o700)

    def listar(self) -> list[dict]:
        return [dict(t) for t in sorted(self._items.values(), key=lambda t: t.get("inicio") or 0, reverse=True)]

    def get(self, tid: str) -> Optional[dict]:
        t = self._items.get(tid) if isinstance(tid, str) else None
        return dict(t) if t else None

    def corriendo(self) -> int:
        return sum(1 for t in self._items.values()
                   if t.get("estado") == "corriendo" and t.get("tipo", "obrera") == "obrera")

    def revisores_corriendo(self) -> int:
        return sum(1 for t in self._items.values() if t.get("estado") == "corriendo" and t.get("tipo") == "revisor")

    # ---- disponibilidad y topes ----
    def disponible(self, ia: str = "cursor") -> bool:
        m = motores.motor(ia)
        return m.aislamiento and bool(self.buscar(ia))

    def disponibles(self) -> dict[str, bool]:
        return {ia: self.disponible(ia) for ia in IAS}

    def _chequear_topes(self) -> None:
        ahora = self.reloj()
        while self._lanzamientos and ahora - self._lanzamientos[0] >= VENTANA_HORA:
            self._lanzamientos.popleft()
        if self.corriendo() + self._preparando >= MAX_SIMULTANEOS:
            raise TraspasoError(429, f"Ya hay {MAX_SIMULTANEOS} Obreras de fondo corriendo: esperá que termine una",
                                {"retry_after": 60})
        if len(self._lanzamientos) + self._preparando >= MAX_POR_HORA:
            falta = math.ceil(VENTANA_HORA - (ahora - self._lanzamientos[0]))
            raise TraspasoError(429, f"Ya se lanzaron {MAX_POR_HORA} Obreras de fondo en la última hora",
                                {"retry_after": max(falta, 1)})

    def _chequear_topes_revisor(self) -> None:
        ahora = self.reloj()
        while self._lanzamientos_rev and ahora - self._lanzamientos_rev[0] >= VENTANA_HORA:
            self._lanzamientos_rev.popleft()
        if self.revisores_corriendo() + self._preparando_rev >= MAX_REVISORES:
            raise TraspasoError(429, f"Ya hay {MAX_REVISORES} Revisores corriendo: esperá que termine uno",
                                {"retry_after": 60})
        if len(self._lanzamientos_rev) + self._preparando_rev >= MAX_REVISORES_HORA:
            falta = math.ceil(VENTANA_HORA - (ahora - self._lanzamientos_rev[0]))
            raise TraspasoError(429, f"Ya se lanzaron {MAX_REVISORES_HORA} Revisores en la última hora",
                                {"retry_after": max(falta, 1)})

    # ---- lanzar ----
    @staticmethod
    def _validar(pedido, nombre, modelo, base) -> tuple[str, str, str]:
        if not isinstance(pedido, str) or not (1 <= len(pedido.strip()) <= MAX_PEDIDO):
            raise TraspasoError(400, f"El pedido tiene que tener entre 1 y {MAX_PEDIDO} caracteres")
        nombre_ok = linea_unica(nombre, 1000) if isinstance(nombre, str) else ""
        if not (1 <= len(nombre_ok) <= MAX_NOMBRE):
            raise TraspasoError(400, "Falta un nombre corto para la Obrera")
        if not modelo_valido(modelo, vacio_ok=True):
            raise TraspasoError(400, "Ese modelo no sirve")
        if base not in ("head", "defecto"):
            raise TraspasoError(400, "Base inválida")
        return pedido.strip(), nombre_ok, modelo

    def _preparar_copia(self, carpeta: str, nombre: str, base: str, ia: str = "cursor") -> dict:
        """Git sincrónico (va en un hilo): worktree nuevo desde HEAD de la carpeta o la rama por defecto."""
        top = _git(carpeta, "rev-parse", "--show-toplevel").stdout.strip()
        comun = _git(carpeta, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.strip()
        top_principal = str(Path(comun).parent)
        if base == "head":
            base_ref = _git(carpeta, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
            base_sha = _git(carpeta, "rev-parse", "HEAD").stdout.strip()
            if base_ref == "HEAD":
                base_ref = base_sha
        else:
            base_ref = base_por_defecto(top)
            base_sha = _git(top, "rev-parse", f"{base_ref}^{{commit}}").stdout.strip()
        slug = slug_de(nombre)
        rama = validar_rama(f"{ia}/{slug}-{secrets.token_hex(2)}")
        ruta = ruta_libre(top_principal, f"{ia}-{slug}")
        crear_worktree(top, rama, ruta, base_sha)
        return {"repo": top, "rama": rama, "ruta": ruta, "base": base_sha, "base_ref": base_ref}

    def _validar_copia(self, ruta: str, permitir_colmena: bool = False) -> None:
        """La copia (y el --workspace) también tiene que caer en una carpeta permitida y, salvo el Revisor, fuera de Colmena."""
        try:
            real = validar_carpeta(ruta, self.plan_cwds())
        except TraspasoError:
            raise TraspasoError(400, "La copia quedaría fuera de las carpetas permitidas") from None
        if real != os.path.realpath(ruta) or (es_repo_colmena(real) and not permitir_colmena):
            raise TraspasoError(400, "La copia quedaría fuera de las carpetas permitidas")

    def _deshacer_copia(self, copia: dict) -> None:
        try:
            self.worktrees.quitar(copia["ruta"])
            quitar_recien_creado(copia["repo"], copia["rama"], copia["ruta"], copia["base"])
        except (TraspasoError, OSError) as exc:
            log.warning("cursor: no pude deshacer la copia (%s)", type(exc).__name__)

    async def lanzar(self, *, carpeta: str, pedido: str, nombre: str, origen: dict,
                     base: Literal["head", "defecto"] = "head", modelo: str = "", ia: str = "cursor") -> dict:
        if ia not in motores.MOTORES:
            raise TraspasoError(400, "Esa IA no sirve para ese trabajo")
        m = motores.motor(ia)
        if not m.aislamiento:
            raise TraspasoError(400, f"{m.nombre} no tiene aislamiento en la notebook: no la uso para Obreras")
        binario = self.buscar(ia)
        if not binario:
            raise TraspasoError(503, f"No encuentro {m.binarios[0]} en la notebook")
        pedido, nombre, modelo = self._validar(pedido, nombre, modelo, base)
        origen = _origen_limpio(origen)
        # Sin await entre el chequeo y la reserva de `_preparando`: en asyncio esto ya es atómico.
        self._chequear_topes()
        self._preparando += 1
        try:
            real = validar_carpeta(carpeta, self.plan_cwds())
            if es_repo_colmena(real):
                raise TraspasoError(400, "Colmena no lanza Obreras en su propio repo")
            copia = await asyncio.to_thread(self._preparar_copia, real, nombre, base, ia)
            try:
                self._validar_copia(copia["ruta"])
                # El cupo por hora se gasta recién con la carpeta y git validados.
                self._lanzamientos.append(self.reloj())
                return await self._arrancar(binario, copia, pedido, nombre, origen, modelo, ia)
            except BaseException:
                await asyncio.to_thread(self._deshacer_copia, copia)
                raise
        finally:
            self._preparando -= 1

    def _preparar_copia_revisor(self, carpeta: str) -> dict:
        """Git sincrónico (va en un hilo): copia descartable desde HEAD, en la rama `revisor/<hex8>`."""
        top = _git(carpeta, "rev-parse", "--show-toplevel").stdout.strip()
        comun = _git(carpeta, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.strip()
        base_sha = _git(carpeta, "rev-parse", "HEAD").stdout.strip()
        base_ref = _git(carpeta, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
        rama = validar_rama(f"revisor/{secrets.token_hex(4)}")
        ruta = ruta_libre(str(Path(comun).parent), f"revisor-{rama.split('/')[1]}")
        crear_worktree(top, rama, ruta, base_sha)
        return {"repo": top, "rama": rama, "ruta": ruta, "base": base_sha,
                "base_ref": base_sha if base_ref == "HEAD" else base_ref}

    def _entrada_revisor(self, t: dict) -> Optional[dict]:
        """La entrada del registro de worktrees que es de este Revisor (rama `revisor/<hex8>` y ruta propias)."""
        rama, ruta = t.get("rama"), t.get("ruta")
        if not (isinstance(rama, str) and RAMA_REVISOR_RE.fullmatch(rama) and isinstance(ruta, str)):
            return None
        return next((e for e in self.worktrees.todas() if e["ruta"] == ruta and e["rama"] == rama), None)

    def _quitar_copia_revisor(self, repo: str, rama: str, ruta: str) -> None:
        """Borra la carpeta y la rama; solo saca la copia del registro si ya no queda nada, para reintentar al arrancar."""
        try:
            _git(repo, "worktree", "remove", "--force", ruta, ok=(0, 128))
            if os.path.lexists(ruta):
                log.warning("cursor: la copia del revisor no se pudo borrar; queda registrada para reintentar")
                return
            if rama_existe(repo, rama):
                _git(repo, "branch", "-D", rama, ok=(0, 1))
            if rama_existe(repo, rama):
                log.warning("cursor: la rama de la copia del revisor no se pudo borrar; queda registrada para reintentar")
                return
            self.worktrees.quitar(ruta)
        except (TraspasoError, OSError) as exc:
            log.warning("cursor: no pude borrar la copia del revisor (%s)", type(exc).__name__)

    def _borrar_copia_revisor(self, t: dict, silencioso: bool = False) -> None:
        """Borra solo la copia de ESTE Revisor, verificada como propia. Sincrónico."""
        entrada = self._entrada_revisor(t)
        if entrada is None:
            if not silencioso:
                log.warning("cursor: la copia del revisor no figura en el registro; no borro nada")
            return
        self._quitar_copia_revisor(entrada["repo"], t["rama"], t["ruta"])

    async def lanzar_revisor(self, *, carpeta: str, pedido: str, base: str, tests: str, origen: dict, ia: str,
                             modelo: str = "") -> dict:
        if ia == "claude":
            raise TraspasoError(400, "El Revisor no corre con Claude: usá un subagente")
        if not isinstance(ia, str) or ia not in motores.MOTORES:
            raise TraspasoError(400, "Esa IA no sirve para ese trabajo")
        m = motores.motor(ia)
        binario = self.buscar(ia)
        if not binario:
            raise TraspasoError(503, f"No encuentro {m.binarios[0]} en la notebook")
        if not isinstance(pedido, str) or not (1 <= len(pedido.strip()) <= MAX_PEDIDO):
            raise TraspasoError(400, f"El pedido tiene que tener entre 1 y {MAX_PEDIDO} caracteres")
        if not modelo_valido(modelo, vacio_ok=True):
            raise TraspasoError(400, "Ese modelo no sirve")
        if not isinstance(base, str) or base.startswith("-") or not BASE_RE.fullmatch(base):
            raise TraspasoError(400, "Base inválida")
        tests = linea_unica(tests, MAX_PEDIDO) if isinstance(tests, str) else ""
        origen = _origen_limpio(origen)
        self._chequear_topes_revisor()
        self._preparando_rev += 1
        try:
            real = validar_carpeta(carpeta, self.plan_cwds())
            preparacion = asyncio.ensure_future(asyncio.to_thread(self._preparar_copia_revisor, real))
            try:
                copia = await asyncio.shield(preparacion)
            except asyncio.CancelledError:
                # El hilo sigue y crea la copia aunque nos cancelen: se espera y se deshace antes de propagar.
                try:
                    creada = await preparacion
                except Exception:
                    creada = None
                if creada:
                    await asyncio.to_thread(self._deshacer_revisor, creada)
                raise
            try:
                self._validar_copia(copia["ruta"], permitir_colmena=True)
                if not await asyncio.to_thread(_existe, copia["ruta"], base):
                    raise TraspasoError(400, "Esa base no existe en la copia")
                archivo = await asyncio.to_thread(escribir_diff_revisor, copia["ruta"], base)
                self._lanzamientos_rev.append(self.reloj())
                return await self._arrancar(binario, copia, pedido.strip(), "Revisor", origen, modelo, ia,
                                            tipo="revisor", armado=armar_pedido_revisor(pedido, base, tests, archivo))
            except BaseException:
                await asyncio.to_thread(self._deshacer_revisor, copia)
                raise
        finally:
            self._preparando_rev -= 1

    def _deshacer_revisor(self, copia: dict) -> None:
        """Deshace la copia recién creada por este lanzamiento (rama `revisor/<hex8>` propia, registrada o no)."""
        if RAMA_REVISOR_RE.fullmatch(copia["rama"]):
            self._quitar_copia_revisor(copia["repo"], copia["rama"], copia["ruta"])

    async def _arrancar(self, binario: str, copia: dict, pedido: str, nombre: str, origen: dict,
                        modelo: str, ia: str = "cursor", *, tipo: str = "obrera", armado: Optional[str] = None) -> dict:
        self.worktrees.agregar({"ruta": copia["ruta"], "repo": copia["repo"], "rama": copia["rama"],
                                "base": copia["base_ref"]})
        tid = uuid.uuid4().hex
        d = self.dir / tid
        self._mkdir(self.dir)
        self._mkdir(d)
        private_write(d / "pedido.md", armado or f"{pedido}\n\n{PIE}\n")
        private_write(d / "salida.jsonl", "")
        errores = os.open(d / "errores.log", os.O_CREAT | os.O_WRONLY | os.O_APPEND, 0o600)
        proceso = self.proceso or asyncio.create_subprocess_exec
        try:
            # El umbral de contexto es solo de las Obreras de fondo: el Revisor es de una sola vuelta.
            ctx = {} if tipo == "revisor" else self.contexto(ia)
            argv = (argv_revisor(ia, binario, copia["ruta"], modelo, d) if tipo == "revisor"
                    else argv_obrera(ia, binario, copia["ruta"], modelo, d, ctx))
            with open(d / "pedido.md", "r", encoding="utf-8") as entrada:
                proc = await proceso(*argv, cwd=copia["ruta"],
                                     stdin=entrada, stdout=asyncio.subprocess.PIPE, stderr=errores,
                                     env=env_obrera(ia, ctx), start_new_session=True)
        except (OSError, ValueError) as exc:
            log.warning("cursor: no pude arrancar %s (%s)", ia, type(exc).__name__)
            raise TraspasoError(503, f"No pude arrancar {motores.motor(ia).binarios[0]}") from exc
        finally:
            os.close(errores)
        t = {"id": tid, "ia": ia, "tipo": tipo, "nombre": nombre, "estado": "corriendo", "ruta": copia["ruta"], "rama": copia["rama"],
             "base": copia["base"], "inicio": int(time.time()), "origen": origen, "pedido": pedido[:PEDIDO_CORTO],
             "modelo": modelo, "codigo": None, "fin": None, "archivos": [], "resumen": "", "log_recortado": False}
        self._items[tid] = t
        self._procs[tid] = proc
        self._guardar()
        self._emitir(tid)
        self.spawn(self._esperar(tid, proc))
        return {k: t[k] for k in ("id", "ia", "nombre", "estado", "ruta", "rama", "base", "inicio", "origen")}

    def _emitir(self, tid: str) -> None:
        if self.emit:
            try:
                self.emit("cursor", {"id": tid, "estado": self._items[tid]["estado"]})
            except Exception as exc:
                log.warning("cursor: emit falló (%s)", type(exc).__name__)

    # ---- esperar el fin ----
    async def _copiar_salida(self, tid: str, stdout) -> bool:
        """Copia la salida al log hasta MAX_LOG; el resto se lee y se descarta para no trabar al proceso."""
        escritos, recortado = 0, False
        fd = os.open(self.dir / tid / "salida.jsonl", os.O_WRONLY | os.O_APPEND)
        try:
            while chunk := await stdout.read(65536):
                libre = MAX_LOG - escritos
                if libre <= 0:
                    recortado = True
                    continue
                parte = chunk[:libre]
                recortado = recortado or len(parte) < len(chunk)
                os.write(fd, parte)
                escritos += len(parte)
        finally:
            os.close(fd)
        return recortado

    def _senal(self, proc, sig) -> None:
        """Siempre al grupo (start_new_session): un nieto puede seguir vivo aunque el principal ya salió."""
        try:
            self.matar(proc.pid, sig)
        except (ProcessLookupError, PermissionError):
            pass

    def _terminar(self, tid: str, proc) -> None:
        self._senal(proc, signal.SIGTERM)
        if tid not in self._kills:
            self._kills[tid] = self.loop().call_later(GRACIA_KILL, self._senal, proc, signal.SIGKILL)

    async def _esperar(self, tid: str, proc) -> None:
        copia = asyncio.ensure_future(self._copiar_salida(tid, proc.stdout)) if proc.stdout else None
        vencido, codigo, recortado, fallo_cierre = False, None, False, False
        estado, archivos, resumen = "error", [], ""
        try:
            try:
                codigo = await self.wait_for(proc.wait(), DURACION_MAX)
            except asyncio.TimeoutError:
                vencido = True
                self._terminar(tid, proc)
                codigo = await proc.wait()
            # El principal salió: lo que quede del grupo se va igual, y la copia del stdout tiene tope.
            self._senal(proc, signal.SIGTERM)
            if copia:
                recortado = await self._fin_de_copia(copia)
            self._senal(proc, signal.SIGKILL)
            if tid in self._cancelados:
                estado = "cancelado"
            elif vencido:
                estado = "vencido"
            else:
                estado = "ok" if codigo == 0 else "error"
            archivos = await asyncio.to_thread(self._archivos, self._items[tid]["ruta"])
            resumen = self._resumen(tid)
        except asyncio.CancelledError:
            # Se apaga el backend: queda "corriendo" en el registro y al arrancar pasa a "interrumpido".
            if copia and not copia.done():
                copia.cancel()
            raise
        except Exception as exc:
            log.warning("cursor: falló el cierre del trabajador (%s)", type(exc).__name__)
            estado, fallo_cierre = "error", True
        self._fin_trabajador(tid, copia, estado=estado, codigo=codigo, archivos=archivos, resumen=resumen,
                             recortado=recortado, fallo_cierre=fallo_cierre)
        if self._items[tid].get("tipo") == "revisor":
            await asyncio.to_thread(self._borrar_copia_revisor, self._items[tid])
        await self._cerrar_trabajador(tid)

    def _fin_trabajador(self, tid: str, copia, *, estado, codigo, archivos, resumen, recortado,
                        fallo_cierre=False) -> None:
        self._procs.pop(tid, None)
        # El grupo ya se mató: el SIGKILL agendado podría caer sobre un pgid reusado.
        kill = self._kills.pop(tid, None)
        if kill is not None and hasattr(kill, "cancel"):
            kill.cancel()
        self._cancelados.discard(tid)
        if copia and not copia.done():
            copia.cancel()
        self._items[tid].update(estado=estado, codigo=codigo, fin=int(time.time()), archivos=archivos,
                                resumen=resumen, log_recortado=recortado, fallo_cierre=fallo_cierre)
        try:
            self._guardar()
        except Exception as exc:
            log.warning("cursor: no pude guardar el registro (%s)", type(exc).__name__)

    async def _fin_de_copia(self, copia) -> bool:
        hecho, _ = await asyncio.wait({copia}, timeout=ESPERA_COPIA)
        if copia not in hecho:
            log.warning("cursor: la salida quedó abierta tras el fin; dejo de copiarla")
            copia.cancel()
            try:
                await copia
            except (asyncio.CancelledError, Exception):
                pass
            return True
        try:
            return copia.result()
        except Exception as exc:
            log.warning("cursor: falló copiar la salida (%s)", type(exc).__name__)
            return False

    async def _cerrar_trabajador(self, tid: str) -> None:
        t = self._items[tid]
        self._emitir(tid)
        if self.avisar:
            titulo = (f"Terminó el Revisor ({motores.motor(t.get('ia') or 'cursor').nombre})" if t.get("tipo") == "revisor"
                      else f"Terminó la {nombre_obrera(t.get('ia') or 'cursor')} «{t['nombre']}»")
            try:
                await self.avisar(titulo, f"Terminó con {_estado_txt(t)}.")
            except Exception as exc:
                log.info("cursor: no pude mandar el push (%s)", type(exc).__name__)
        for fn in list(self.al_terminar):
            try:
                fn(dict(t))
            except Exception as exc:
                log.warning("cursor: al_terminar falló (%s)", type(exc).__name__)

    @staticmethod
    def _archivos(ruta: str) -> list[str]:
        try:
            raw = _git(ruta, "status", "--porcelain", "-z", "--untracked-files=all").stdout
        except TraspasoError:
            return []
        out, partes, i = [], raw.split("\0"), 0
        while i < len(partes) and len(out) < MAX_ARCHIVOS:
            entrada = partes[i]
            i += 1
            if len(entrada) < 4:
                continue
            if entrada[0] in "RC":
                i += 1
            out.append(CONTROL_RE.sub("?", entrada[3:]))
        return out

    def _leer_cola(self, tid: str) -> str:
        try:
            with open(self.dir / tid / "salida.jsonl", "rb") as fh:
                tam = fh.seek(0, os.SEEK_END)
                fh.seek(max(tam - COLA_BYTES, 0))
                return fh.read().decode("utf-8", "replace")
        except OSError:
            return ""

    def _resumen(self, tid: str) -> str:
        t = self._items[tid]
        ultimo = resumen_final(t.get("ia") or "cursor", self._leer_cola(tid), self.dir / tid)
        return linea_unica(redactar_basico(ultimo), MAX_HALLAZGOS if t.get("tipo") == "revisor" else MAX_RESUMEN)

    def cola_log(self, tid: str) -> str:
        if not TID_RE.fullmatch(tid or "") or tid not in self._items:
            return ""
        lineas = [linea_unica(_texto_evento(ev), 1000) for ev in _eventos(self._leer_cola(tid))]
        texto = redactar_basico("\n".join(x for x in lineas if x))
        return texto if len(texto) <= MAX_COLA else "…" + texto[-(MAX_COLA - 1):]

    # ---- cancelar, arranque y apagado ----
    def cancelar(self, tid: str) -> bool:
        proc = self._procs.get(tid)
        if not proc or self._items.get(tid, {}).get("estado") != "corriendo":
            return False
        self._cancelados.add(tid)
        self._terminar(tid, proc)
        return True

    async def al_arrancar(self) -> None:
        """Lo que figuraba corriendo es de un backend anterior: no se puede re-adoptar (E-6)."""
        sueltos = [tid for tid, t in self._items.items() if t.get("estado") == "corriendo" and tid not in self._procs]
        for tid in sueltos:
            self._items[tid].update(estado="interrumpido", codigo=None, fin=int(time.time()))
        if sueltos:
            self._guardar()
        for tid in sueltos:
            if self._items[tid].get("tipo") == "revisor":
                await asyncio.to_thread(self._borrar_copia_revisor, self._items[tid])
            await self._cerrar_trabajador(tid)
        # El backend pudo morir entre guardar el estado final y borrar la copia.
        for t in [t for t in self._items.values() if t.get("tipo") == "revisor" and t.get("estado") != "corriendo"]:
            await asyncio.to_thread(self._borrar_copia_revisor, t, True)

    async def cerrar(self) -> None:
        procs = list(self._procs.values())
        for proc in procs:
            self._senal(proc, signal.SIGTERM)
        if procs:
            esperas = [asyncio.ensure_future(p.wait()) for p in procs]
            await asyncio.wait(esperas, timeout=GRACIA_CIERRE)
            for e in esperas:
                if not e.done():
                    e.cancel()
        for proc in procs:
            self._senal(proc, signal.SIGKILL)
