from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError

from .cierre import CierreBody, PreviewBody
from .dominio import TraspasoError
from .guardado import Lote


class GuardadoAccionBody(BaseModel):
    lote_id: str = Field(..., max_length=128)
    accion: Literal["cerrar_igual", "esperar_mas"]


def build_router(*, cierres, guardado) -> APIRouter:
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

    return router
