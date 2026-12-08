from fastapi import APIRouter
from fastapi.responses import JSONResponse

from .dominio import TraspasoError


def build_router(archivos, comandos) -> APIRouter:
    router = APIRouter()

    @router.get("/sesiones/archivos")
    async def sesiones_archivos(pane_id: str = "", q: str = ""):
        try:
            data = await archivos.buscar(pane_id, q)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail}, status_code=exc.status)
        return JSONResponse(data, headers={"Cache-Control": "no-store"})

    @router.get("/sesiones/comandos")
    async def sesiones_comandos(pane_id: str = ""):
        try:
            data = await comandos.disponibles(pane_id)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail}, status_code=exc.status)
        return JSONResponse(data, headers={"Cache-Control": "no-store"})

    @router.get("/sesiones/comandos-corridos")
    async def sesiones_comandos_corridos(pane_id: str = ""):
        try:
            data = await comandos.historial(pane_id)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail}, status_code=exc.status)
        return JSONResponse(data, headers={"Cache-Control": "no-store"})

    return router
