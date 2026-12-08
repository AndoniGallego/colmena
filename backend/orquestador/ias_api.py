"""Rutas /api/ias: qué IA hace cada trabajo. Se incluyen en el router `api` (sesión + CSRF)."""
from fastapi import APIRouter, Body, HTTPException
from fastapi.responses import JSONResponse

from .dominio import TraspasoError

NO_STORE = {"Cache-Control": "no-store"}


def build_router(ias) -> APIRouter:
    router = APIRouter()

    @router.get("/ias")
    async def ias_estado():
        return JSONResponse(ias.estado(), headers=NO_STORE)

    @router.put("/ias")
    async def ias_guardar(cuerpo: dict = Body(...)):
        try:
            return JSONResponse(ias.guardar(cuerpo.get("trabajos"), cuerpo.get("contexto")), headers=NO_STORE)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    return router
