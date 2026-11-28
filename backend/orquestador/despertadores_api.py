"""API de despertadores para Ando. Se incluye en el router `api`: exige sesión y mismo origen.

Ando no necesita tarjeta: programa un mensaje a su propia sesión. Cancelar no pide PIN (solo apaga algo pendiente).
"""
import re
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .despertadores import DespertadorError, Despertadores

DID_RE = re.compile(r"^[a-f0-9]{32}$")
PANE_RE = r"^[A-Za-z0-9:_%.-]{1,64}$"
SH = {"Cache-Control": "no-store"}


class CrearBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pane_id: str = Field(..., pattern=PANE_RE)
    texto: str = Field(..., min_length=1, max_length=3800)
    disparo: dict


def build_router(despertadores: Despertadores, nombre_de: Callable[[str], Optional[str]]) -> APIRouter:
    """`nombre_de(pane)` devuelve el nombre de la sesión abierta o None si no está."""
    router = APIRouter()

    def falla(exc: DespertadorError) -> HTTPException:
        status = {"no_encontrada": 404, "tope": 429}.get(exc.codigo, 422)
        return HTTPException(status_code=status, detail=exc.mensaje)

    @router.get("/despertadores")
    async def listar(pane_id: Optional[str] = None):
        if pane_id is not None and not re.match(PANE_RE, pane_id):
            raise HTTPException(status_code=422, detail="pane inválido")
        return JSONResponse({"items": despertadores.listar(pane=pane_id)}, headers=SH)

    @router.post("/despertadores")
    async def crear(request: Request):
        try:
            body = CrearBody.model_validate(await request.json())
        except (ValidationError, ValueError) as exc:
            raise HTTPException(status_code=422, detail="cuerpo inválido") from exc
        nombre = nombre_de(body.pane_id)
        if nombre is None:
            raise HTTPException(status_code=404, detail="Esa sesión ya no está abierta")
        try:
            d = despertadores.crear(destino={"pane_id": body.pane_id, "nombre": nombre}, texto=body.texto,
                                    disparo=body.disparo, origen={"tipo": "ando"})
        except DespertadorError as exc:
            raise falla(exc) from exc
        return JSONResponse(d, headers=SH)

    @router.delete("/despertadores/{did}")
    async def cancelar(did: str):
        if not DID_RE.match(did):
            raise HTTPException(status_code=422, detail="id inválido")
        try:
            d = despertadores.cancelar(did)
        except DespertadorError as exc:
            raise falla(exc) from exc
        return JSONResponse(d, headers=SH)

    return router
