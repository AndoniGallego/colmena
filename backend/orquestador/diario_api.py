from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .diario import DiarioService
from .idiomas import idioma_de


def build_router(diario: DiarioService) -> APIRouter:
    router = APIRouter()

    @router.get("/diario")
    async def diario_leer(request: Request):
        """El diario de hoy; lo de ayer viene adentro (el front no pide otro día)."""
        datos = await diario.leer(idioma_de(request))
        return JSONResponse(datos, headers={"Cache-Control": "no-store"})

    @router.post("/diario/refrescar")
    async def diario_refrescar(request: Request):
        datos = await diario.refrescar(idioma_de(request))
        return JSONResponse(datos, headers={"Cache-Control": "no-store"})

    @router.post("/diario/buen-dia")
    async def diario_buen_dia():
        """El notch confirma que mostró el "Buen día": recién ahí queda gastado el del día."""
        diario.confirmar_buen_dia()
        return {"ok": True}

    return router
