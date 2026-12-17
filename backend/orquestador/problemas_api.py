"""Problemas que reportaron las sesiones, para Ando. Se incluye en el router `api`: exige sesión y mismo origen.

Marcar visto o borrar no pide PIN: solo ordena una lista de avisos.
"""
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse

from .problemas import ID_RE, ProblemasStore

SH = {"Cache-Control": "no-store"}


def build_router(store: ProblemasStore, emit: Callable[[], None]) -> APIRouter:
    router = APIRouter()

    def id_valido(pid: str) -> None:
        if not ID_RE.match(pid):
            raise HTTPException(status_code=422, detail="id inválido")

    @router.get("/problemas")
    async def listar():
        items = store.listar()
        return JSONResponse({"items": items, "sin_ver": sum(1 for i in items if not i["visto"])}, headers=SH)

    @router.post("/problemas/vistos")
    async def vistos(sesion: Optional[str] = Query(None, max_length=80)):
        n = store.marcar_todos_vistos(sesion)
        emit()
        return JSONResponse({"marcados": n}, headers=SH)

    @router.post("/problemas/limpiar")
    async def limpiar(sesion: Optional[str] = Query(None, max_length=80)):
        n = store.borrar_vistos(sesion)
        emit()
        return JSONResponse({"borrados": n}, headers=SH)

    @router.post("/problemas/{pid}/visto")
    async def visto(pid: str):
        id_valido(pid)
        item = store.marcar_visto(pid)
        if item is None:
            raise HTTPException(status_code=404, detail="Ese problema ya no está")
        emit()
        return JSONResponse(item, headers=SH)

    @router.delete("/problemas/{pid}")
    async def borrar(pid: str):
        id_valido(pid)
        if not store.borrar(pid):
            raise HTTPException(status_code=404, detail="Ese problema ya no está")
        emit()
        return JSONResponse({"ok": True}, headers=SH)

    return router
