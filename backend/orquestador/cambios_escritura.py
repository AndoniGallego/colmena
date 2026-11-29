"""Rutas de Commitear (dentro de Cambios): índice, preparar/sacar por archivo o hunk, mensaje y commit. Nunca push.

El cliente manda rutas, ids de hunk y la firma que vio; el servidor recalcula todo y arma los parches.
"""
import json
import os
from pathlib import Path
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .commit_mensaje import borrador_commit, texto_pedido
from .comentarios_diff import resolver_sesion, validar_sid
from .dominio import TraspasoError
from .envio_sesion import mandar
from .indice import IndiceError
from .papelera_git import id_valido

MAX_ITEMS = 200
MAX_AUDITORIA = 2_000_000
FIRMA = r"^[0-9a-f]{1,64}$"
IdHunk = Annotated[str, Field(pattern=r"^[0-9a-f]{12}$")]


class Item(BaseModel):
    path: str = Field(..., min_length=1, max_length=400)
    hunks: Optional[list[IdHunk]] = Field(None, min_length=1, max_length=MAX_ITEMS)


class ItemsBody(BaseModel):
    firma: str = Field(..., pattern=FIRMA)
    items: list[Item] = Field(..., min_length=1, max_length=MAX_ITEMS)


class CommitBody(BaseModel):
    firma: str = Field(..., pattern=FIRMA)
    mensaje: str = Field(..., min_length=1, max_length=6000)
    confirmo_rama: Optional[str] = Field(None, max_length=300)


class PedirBody(BaseModel):
    id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{8,64}$")


def auditoria_en_archivo(ruta: Path):
    """Cada escritura queda en una línea JSON; pasado el tope, el archivo se rota a `.1`."""
    def escribir(registro: dict) -> None:
        try:
            ruta.parent.mkdir(parents=True, exist_ok=True)
            if ruta.exists() and ruta.stat().st_size > MAX_AUDITORIA:
                os.replace(ruta, ruta.with_suffix(ruta.suffix + ".1"))
            with ruta.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(registro, ensure_ascii=False) + "\n")
        except OSError:
            pass
    return escribir


def _items(body: ItemsBody) -> list:
    return [{"path": i.path, "hunks": i.hunks} for i in body.items]


def build_router(*, hub, cfg, indice_svc, propuestas, mensajes) -> APIRouter:
    router = APIRouter()

    async def _carpeta(sid: str) -> tuple:
        return await resolver_sesion(hub, cfg, sid)

    async def _hacer(coro):
        try:
            return await coro
        except IndiceError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detalle)

    @router.get("/sesiones/{sid}/cambios/indice")
    async def indice(sid: str):
        _, carpeta = await _carpeta(sid)
        return await indice_svc.estado(carpeta)

    @router.get("/sesiones/{sid}/cambios/indice/archivo")
    async def indice_archivo(sid: str, path: str, lado: Literal["staged", "unstaged", "nuevos"]):
        _, carpeta = await _carpeta(sid)
        return await _hacer(indice_svc.archivo(carpeta, path, lado))

    @router.post("/sesiones/{sid}/cambios/stage")
    async def preparar(sid: str, body: ItemsBody):
        _, carpeta = await _carpeta(sid)
        return await _hacer(indice_svc.preparar(carpeta, body.firma, _items(body), quien=sid))

    @router.post("/sesiones/{sid}/cambios/unstage")
    async def sacar(sid: str, body: ItemsBody):
        _, carpeta = await _carpeta(sid)
        return await _hacer(indice_svc.sacar(carpeta, body.firma, _items(body), quien=sid))

    @router.post("/sesiones/{sid}/cambios/descartar")
    async def descartar(sid: str, body: ItemsBody):
        _, carpeta = await _carpeta(sid)
        return await _hacer(indice_svc.descartar(carpeta, body.firma, _items(body), quien=sid))

    @router.get("/sesiones/{sid}/cambios/papelera")
    async def papelera(sid: str):
        _, carpeta = await _carpeta(sid)
        return await indice_svc.papelera_lista(carpeta)

    @router.post("/sesiones/{sid}/cambios/papelera/{pid}/restaurar")
    async def restaurar(sid: str, pid: str):
        if not id_valido(pid):
            raise HTTPException(status_code=400, detail="Ese id de papelera no es válido")
        _, carpeta = await _carpeta(sid)
        return await _hacer(indice_svc.restaurar(carpeta, pid, quien=sid))

    @router.post("/sesiones/{sid}/cambios/commit")
    async def commitear(sid: str, body: CommitBody):
        _, carpeta = await _carpeta(sid)
        r = await _hacer(indice_svc.commit(carpeta, body.firma, body.mensaje, body.confirmo_rama, quien=sid))
        propuestas.borrar(sid)
        return r

    @router.get("/sesiones/{sid}/cambios/mensaje")
    async def mensaje(sid: str):
        _, carpeta = await _carpeta(sid)
        e = await indice_svc.estado(carpeta)
        preparados = [a["path"] for a in e.get("staged", [])]
        return {"borrador": borrador_commit(preparados) if preparados else "", "propuesta": propuestas.leer(sid)}

    @router.post("/sesiones/{sid}/cambios/mensaje/pedir")
    async def pedir_mensaje(sid: str, body: PedirBody):
        validar_sid(sid)
        agent, carpeta = await _carpeta(sid)
        e = await indice_svc.estado(carpeta)
        preparados = [a["path"] for a in e.get("staged", [])]
        if not preparados:
            raise HTTPException(status_code=400, detail="No hay nada preparado para pedirle un mensaje")
        try:
            await mandar(mensajes, pane_id=agent["pane_id"], texto=texto_pedido(e["rama"], preparados),
                         origen="comentario-diff", ident=f"pc-{body.id}", destino=agent.get("doing") or "")
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)
        return {"ok": True}

    return router
