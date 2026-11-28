import asyncio
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse

from .digest import SESSION_ID
from .memoria import Demasiado

log = logging.getLogger(__name__)


def build_router(memoria) -> APIRouter:
    router = APIRouter()

    @router.get("/memoria/estado")
    async def memoria_estado():
        return JSONResponse(await asyncio.to_thread(memoria.estado), headers={"Cache-Control": "no-store"})

    @router.post("/memoria/reindexar")
    async def memoria_reindexar():
        if not memoria.habilitada:
            raise HTTPException(status_code=409, detail="la memoria está deshabilitada")
        try:
            memoria.reindexar()
        except Demasiado:
            raise HTTPException(status_code=429, detail="Ya se reindexó hace poco: probá en unos minutos")
        return {"ok": True}

    @router.delete("/memoria/indice")
    async def memoria_borrar():
        await asyncio.to_thread(memoria.borrar)
        return {"ok": True}

    @router.get("/memoria/cita")
    async def memoria_cita(session_id: str = "", turno: Optional[int] = None, engram: Optional[int] = None):
        if engram is not None:
            if engram < 1:
                raise HTTPException(status_code=400, detail="id inválido")
            cita = await asyncio.to_thread(memoria.cita_engram, engram)
        else:
            if not SESSION_ID.match(session_id) or turno is None or turno < 0:
                raise HTTPException(status_code=400, detail="cita inválida")
            cita = await asyncio.to_thread(memoria.cita_sesion, session_id, turno)
        if cita is None:
            raise HTTPException(status_code=404, detail="No encontré ese fragmento")
        return JSONResponse(cita, headers={"Cache-Control": "no-store"})

    return router
