"""Cambios de una sesión (lista, archivo, base, pendientes) y comentarios mandados a esa sesión en un solo mensaje."""
import time
from typing import Literal, Optional

import re

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

from .avisos import SESSION_RE
from .board import find_session_agent
from .cambios import AlcanceInvalido
from .enchufe import TerminalesError
from .envio_sesion import bloque_datos, linea_unica, mandar
from .mensaje import MAX_TEXT
from .nueva_terminal import validar_carpeta
from .dominio import TraspasoError

MAX_FRAGMENTO = 300
TOPE_DATOS = MAX_TEXT
MAX_RANGO = 200
MAX_PENDIENTES = 10
# Pendientes que pueden juntarse entre dispositivos (se mandan de a MAX_PENDIENTES) y lápidas que se recuerdan.
MAX_PENDIENTES_UNIDOS = 2 * MAX_PENDIENTES
MAX_LAPIDAS = 100
ID_PENDIENTE = r"^[A-Za-z0-9_-]{1,64}$"
CAMPOS = ("path", "lado", "desde", "hasta", "fragmento", "texto")
LADOS = {"nuevo": "líneas nuevas", "viejo": "líneas borradas"}
SIGUIO = "La sesión siguió trabajando: actualizá antes de mandar"


class Comentario(BaseModel):
    path: str = Field(..., min_length=1, max_length=400)
    lado: Literal["nuevo", "viejo"]
    desde: int = Field(..., ge=1, le=10_000_000)
    hasta: int = Field(..., ge=1, le=10_000_000)
    fragmento: str = Field("", max_length=4000)
    texto: str = Field(..., min_length=1, max_length=1000)

    @model_validator(mode="after")
    def _rango(self):
        if not self.desde <= self.hasta <= self.desde + MAX_RANGO - 1:
            raise ValueError("rango de líneas inválido")
        return self


class ComentariosBody(BaseModel):
    id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{8,64}$")
    comentarios: list[Comentario] = Field(..., min_length=1, max_length=MAX_PENDIENTES)
    head: str = Field("", pattern=r"^[0-9a-f]{0,40}$")
    base: Optional[str] = Field(None, max_length=200)
    alcance: str = Field("todo", max_length=60)
    # Ids de los pendientes que viajan en este envío: al mandarse quedan como mandados en el servidor.
    ids: list[str] = Field(default_factory=list, max_length=MAX_PENDIENTES)

    @model_validator(mode="after")
    def _ids(self):
        if any(not isinstance(i, str) or not re.match(ID_PENDIENTE, i) for i in self.ids):
            raise ValueError("id de pendiente inválido")
        return self


class Registro(BaseModel):
    """Un pendiente con su versión, o la lápida de uno borrado o ya mandado (sin contenido)."""
    id: str = Field(..., pattern=ID_PENDIENTE)
    actualizado: int = Field(0, ge=0, le=10**14)
    estado: Literal["pendiente", "borrado", "mandado"] = "pendiente"
    path: Optional[str] = None
    lado: Optional[str] = None
    desde: Optional[int] = None
    hasta: Optional[int] = None
    fragmento: Optional[str] = ""
    texto: Optional[str] = None

    @model_validator(mode="after")
    def _contenido(self):
        if self.estado == "pendiente":
            Comentario(**{k: getattr(self, k) for k in CAMPOS})
        return self

    def guardable(self) -> dict:
        if self.estado != "pendiente":
            return {"id": self.id, "actualizado": self.actualizado, "estado": self.estado}
        return {"id": self.id, **{k: getattr(self, k) for k in CAMPOS}, "actualizado": self.actualizado,
                "estado": "pendiente"}


class PendientesBody(BaseModel):
    comentarios: list[Registro] = Field(..., max_length=MAX_PENDIENTES_UNIDOS + MAX_LAPIDAS)
    op: str = Field("", pattern=r"^([A-Za-z0-9_-]{8,64})?$")


ORDEN_ESTADO = {"pendiente": 0, "borrado": 1, "mandado": 2}


def registro_guardado(r) -> Optional[dict]:
    """Normaliza lo guardado (los pendientes de antes no traían versión ni estado); None si está roto."""
    if not isinstance(r, dict):
        return None
    try:
        return Registro(**{"actualizado": 0, "estado": "pendiente", **r}).guardable()
    except (ValueError, TypeError):
        return None


def gana(a: dict, b: dict) -> dict:
    """Entre dos versiones del mismo id: borrado y mandado no tienen vuelta; entre iguales, la más nueva."""
    ka = (ORDEN_ESTADO[a["estado"]], a["actualizado"])
    kb = (ORDEN_ESTADO[b["estado"]], b["actualizado"])
    return b if kb > ka else a


def unir_pendientes(guardados: list, nuevos: list) -> list:
    """Une por id con la regla de `gana`; recorta las lápidas más viejas. Mismo criterio que el front."""
    por_id: dict = {}
    for r in [*guardados, *nuevos]:
        por_id[r["id"]] = gana(por_id[r["id"]], r) if r["id"] in por_id else r
    lista = list(por_id.values())
    lapidas = sorted((r for r in lista if r["estado"] != "pendiente"), key=lambda r: (r["actualizado"], r["id"]))
    sobran = {r["id"] for r in lapidas[:max(0, len(lapidas) - MAX_LAPIDAS)]}
    return [r for r in lista if r["id"] not in sobran]


def marcar_mandados(guardados: list, ids: list, ahora: int) -> list:
    lapidas = [{"id": i, "actualizado": ahora, "estado": "mandado"} for i in ids]
    return unir_pendientes(guardados, lapidas)


class BaseBody(BaseModel):
    base: Optional[str] = Field(None, max_length=200)


def texto_alcance(alcance: str, base: str) -> str:
    if alcance.startswith("commit:"):
        return f"del commit {alcance[len('commit:'):][:7]}"
    if alcance == "todo" and base:
        return f"contra {base}, con lo sin commitear"
    return "solo lo sin commitear"


def _item(n: int, c: Comentario) -> str:
    rango = f"L{c.desde}" if c.desde == c.hasta else f"L{c.desde}-{c.hasta}"
    return f"{n}) {rango} ({LADOS[c.lado]}) → {linea_unica(c.texto, 1000)}"


def _neutro(texto: str, tope: int) -> str:
    return linea_unica(texto, tope).replace("«", "‹").replace("»", "›").replace("→", "->")


def _dato(n: int, c: Comentario) -> str:
    ruta = _neutro(c.path, 400)
    frag = _neutro(c.fragmento, MAX_FRAGMENTO)
    return f"{n}) {ruta} «{frag}»" if frag else f"{n}) {ruta}"


def armar_mensaje(comentarios: list[Comentario], alcance: str, head: str) -> str:
    """`alcance` ya en palabras (ver `texto_alcance`); `head` corto al momento de leer el diff."""
    n = len(comentarios)
    if n == 1:
        cab = (f"Ando revisó tus cambios ({alcance}) y te deja 1 comentario. Aplicalo en esta rama; si no te cierra "
               "o choca con otra cosa, preguntale antes de seguir.")
    else:
        cab = (f"Ando revisó tus cambios ({alcance}) y te deja {n} comentarios. Aplicalos en esta rama; si alguno no "
               "te cierra o choca con otro, preguntale antes de seguir.")
    if head:
        cab += f" Si el archivo cambió desde HEAD {head[:7]}, ubicá la línea por el fragmento."
    partes = [cab, *(_item(i, c) for i, c in enumerate(comentarios, 1))]
    datos = [_dato(i, c) for i, c in enumerate(comentarios, 1)]
    partes.append(bloque_datos("archivos y fragmentos del diff", " ".join(datos), TOPE_DATOS))
    return " ".join(partes)


def _norm(linea: str) -> str:
    return " ".join(linea.split())


def _lineas_del_diff(diff: str) -> list[str]:
    out = []
    for raw in (diff or "").splitlines():
        if raw.startswith("@@") or raw.startswith("\\"):
            continue
        out.append(_norm(raw[1:] if raw[:1] in "+- " else raw))
    return out


def fragmento_en_diff(fragmento: str, diff: str) -> bool:
    """Cada línea del fragmento aparece, en orden, entre las líneas del diff (sin prefijo +/-/espacio)."""
    if not fragmento.strip():
        return True
    lineas = iter(_lineas_del_diff(diff))
    return all(any(l == q for l in lineas) for q in (_norm(x) for x in fragmento.splitlines()))


def validar_sid(sid: str) -> None:
    if not SESSION_RE.match(sid):
        raise HTTPException(status_code=400, detail="sid inválido")


async def resolver_sesion(hub, cfg, sid: str) -> tuple:
    """(agente, carpeta validada) de una sesión abierta; HTTPException si no está o su carpeta no se permite."""
    validar_sid(sid)
    try:
        agent = find_session_agent(await hub.current(), sid)
    except (TerminalesError, OSError, ValueError) as exc:
        raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
    if not agent:
        raise HTTPException(status_code=404, detail="Esa sesión ya no está abierta")
    try:
        carpeta = validar_carpeta(agent.get("cwd") or "", cfg.plan_cwds_con_self())
    except TraspasoError:
        raise HTTPException(status_code=403, detail="La carpeta de la sesión no está entre las permitidas")
    return agent, carpeta


def build_router(*, hub, cambios_svc, mensajes, cfg, state) -> APIRouter:
    router = APIRouter()
    _sid = validar_sid

    async def _sesion(sid: str) -> tuple:
        return await resolver_sesion(hub, cfg, sid)

    @router.get("/sesiones/{sid}/cambios")
    async def sesion_cambios(sid: str, refrescar: bool = False, base: Optional[str] = None,
                             alcance: str = "todo", solo_firma: bool = False):
        _, carpeta = await _sesion(sid)
        try:
            if solo_firma:
                return {"firma": await cambios_svc.firma(carpeta, base, alcance)}
            return await cambios_svc.cambios(carpeta, base=base, alcance=alcance, refrescar=refrescar)
        except AlcanceInvalido as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    @router.get("/sesiones/{sid}/cambios/archivo")
    async def sesion_cambios_archivo(sid: str, path: str, base: Optional[str] = None, alcance: str = "todo"):
        _, carpeta = await _sesion(sid)
        try:
            return await cambios_svc.archivo(carpeta, path, base=base, alcance=alcance)
        except AlcanceInvalido as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        except KeyError:
            raise HTTPException(status_code=404, detail="Ese archivo no está entre los cambios: tocá Actualizar")

    @router.put("/sesiones/{sid}/cambios/base")
    async def sesion_cambios_base(sid: str, body: BaseBody):
        _, carpeta = await _sesion(sid)
        repo = await cambios_svc.repo_principal(carpeta)
        if not repo:
            raise HTTPException(status_code=400, detail="Esta carpeta no es un repo git")
        if body.base is not None:
            datos = await cambios_svc.cambios(carpeta, refrescar=True)
            if body.base not in {c["nombre"] for c in datos.get("base_candidatas", [])}:
                raise HTTPException(status_code=400, detail="Esa base no está entre las candidatas")
        state.set_base_cambios(repo, body.base)
        return {"ok": True}

    def _guardados(sid: str) -> dict:
        raw = state.pendientes_diff(sid)
        lista = [r for r in (registro_guardado(x) for x in raw["comentarios"]) if r]
        return {"comentarios": unir_pendientes([], lista), "op": raw["op"]}

    @router.get("/sesiones/{sid}/cambios/pendientes")
    async def sesion_pendientes(sid: str):
        _sid(sid)
        return _guardados(sid)

    @router.put("/sesiones/{sid}/cambios/pendientes")
    async def sesion_pendientes_guardar(sid: str, body: PendientesBody):
        """Une con lo guardado (gana la versión más nueva de cada id; borrados y mandados no vuelven)."""
        _sid(sid)
        unidos = unir_pendientes(_guardados(sid)["comentarios"], [c.guardable() for c in body.comentarios])
        if sum(1 for r in unidos if r["estado"] == "pendiente") > MAX_PENDIENTES_UNIDOS:
            raise HTTPException(status_code=422, detail="Demasiados comentarios pendientes: mandá algunos primero")
        state.set_pendientes_diff(sid, unidos, body.op)
        return {"comentarios": unidos, "op": body.op}

    def _marcar(sid: str, ids: list) -> None:
        if not ids:
            return
        actual = _guardados(sid)
        state.set_pendientes_diff(sid, marcar_mandados(actual["comentarios"], ids, int(time.time() * 1000)),
                                  actual["op"])

    @router.post("/sesiones/{sid}/cambios/comentarios")
    async def comentarios_a_la_sesion(sid: str, body: ComentariosBody):
        agent, carpeta = await _sesion(sid)
        try:
            datos = await cambios_svc.cambios(carpeta, base=body.base, alcance=body.alcance, refrescar=True)
        except AlcanceInvalido as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        en_lista = {a["path"] for a in datos.get("archivos", [])}
        if any(c.path not in en_lista for c in body.comentarios):
            raise HTTPException(status_code=409, detail="Ese archivo ya no está entre los cambios: tocá Actualizar")
        alcance = datos.get("alcance") or body.alcance
        if not alcance.startswith("commit:") and body.head[:7] != datos.get("head", ""):
            raise HTTPException(status_code=409, detail=SIGUIO)
        diffs: dict = {}
        for c in body.comentarios:
            if c.path not in diffs:
                try:
                    diffs[c.path] = (await cambios_svc.archivo(carpeta, c.path, base=body.base,
                                                               alcance=body.alcance))["diff"]
                except KeyError:
                    raise HTTPException(status_code=409, detail="Ese archivo ya no está entre los cambios: tocá Actualizar")
        if any(not fragmento_en_diff(c.fragmento, diffs[c.path]) for c in body.comentarios):
            raise HTTPException(status_code=400, detail="El fragmento ya no está en el diff: actualizá")
        texto = armar_mensaje(body.comentarios, texto_alcance(alcance, datos.get("base", "")), datos.get("head", ""))
        if len(texto) > MAX_TEXT:
            raise HTTPException(status_code=400,
                                detail="Es mucho para un solo mensaje: mandá menos comentarios por vez")
        try:
            await mandar(mensajes, pane_id=agent["pane_id"], texto=texto, origen="comentario-diff",
                         ident=f"cd-{body.id}", destino=agent.get("doing") or "")
        except TraspasoError as exc:
            if exc.status == 409 and exc.detail.startswith("Ya se mandó"):
                _marcar(sid, body.ids)
            raise HTTPException(status_code=exc.status, detail=exc.detail)
        _marcar(sid, body.ids)
        return {"ok": True, "enviados": len(body.comentarios)}

    return router
