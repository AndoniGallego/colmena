from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError

from .cierre import CierreBody, PreviewBody
from .dominio import TraspasoError
from .guardado import Lote
from .mudanza import MudanzaBody, MudarTodasBody, RetomarBody


class GuardadoAccionBody(BaseModel):
    lote_id: str = Field(..., max_length=128)
    accion: Literal["cerrar_igual", "esperar_mas"]


def build_router(*, cierres, guardado, mudanzas, sombra) -> APIRouter:
    router = APIRouter()

    @router.post("/close/preview")
    async def close_preview(request: Request):
        try:
            body = PreviewBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await cierres.preview(body)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail, **exc.extra}, status_code=exc.status)

    @router.post("/close/execute")
    async def close_execute(request: Request):
        try:
            body = CierreBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        if body.origen in ("plan", "pedido-pestana"):
            raise HTTPException(status_code=400, detail="origen inválido")
        try:
            out = await guardado.iniciar_uno(body, sin_guardar=body.sin_guardar)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail, **exc.extra}, status_code=exc.status)
        return {"ok": True, "guardando": out.public()} if isinstance(out, Lote) else out

    @router.get("/mudanza")
    async def mudanza_candidatas():
        return await mudanzas.candidatas()

    async def _mudanza(request: Request, modelo, accion):
        try:
            body = modelo.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await accion(body)
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail, **exc.extra}, status_code=exc.status)

    @router.post("/mudanza/execute")
    async def mudanza_execute(request: Request):
        return await _mudanza(request, MudanzaBody, mudanzas.mudar)

    @router.post("/mudanza/todas")
    async def mudanza_todas(request: Request):
        return await _mudanza(request, MudarTodasBody, mudanzas.mudar_todas)

    @router.post("/mudanza/retomar")
    async def mudanza_retomar(request: Request):
        return await _mudanza(request, RetomarBody, mudanzas.retomar)

    @router.get("/close/guardado")
    async def close_guardado_lista():
        return {"lotes": guardado.listar()}

    @router.post("/close/guardado")
    async def close_guardado_accion(request: Request):
        try:
            body = GuardadoAccionBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return {"guardando": await guardado.accion(body.lote_id, body.accion)}
        except TraspasoError as exc:
            return JSONResponse({"detail": exc.detail, **exc.extra}, status_code=exc.status)

    @router.get("/ganchos/sombra")
    def ganchos_sombra(dias: int = Query(7, ge=1, le=30)):
        return {"dias": sombra.resumen(dias)}

    return router
