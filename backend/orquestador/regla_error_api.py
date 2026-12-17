"""«Que no se repita»: proponer, aprobar y rechazar una regla o un gancho. Se incluye en el router `api` (sesión y origen)."""
from typing import Optional

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .regla_error import ReglaError, ReglaErrorError

SH = {"Cache-Control": "no-store"}


class PedidoProponer(BaseModel):
    origen: str = Field(max_length=20)
    sesion_id: str = Field("", max_length=80)
    nombre: str = Field("", max_length=120)
    tipo: str = Field("", max_length=40)
    detalle: str = Field(max_length=400)


class PedidoAprobar(BaseModel):
    destino: str = Field(max_length=10)
    titulo: str = Field("", max_length=80)
    texto: str = Field("", max_length=2000)
    patron: str = Field("", max_length=400)
    mensaje: str = Field("", max_length=400)


def build_router(regla: ReglaError) -> APIRouter:
    router = APIRouter()

    def falla(e: ReglaErrorError) -> JSONResponse:
        return JSONResponse({"error": e.mensaje, "codigo": e.codigo}, status_code=e.estado, headers=SH)

    @router.post("/regla-error/proponer")
    async def proponer(p: PedidoProponer):
        try:
            return JSONResponse(await regla.proponer(p.origen, p.sesion_id, p.nombre, p.tipo, p.detalle), headers=SH)
        except ReglaErrorError as e:
            return falla(e)

    @router.post("/regla-error/{pid}/aprobar")
    def aprobar(pid: str, p: PedidoAprobar):
        try:
            return JSONResponse(regla.aprobar(pid, p.destino, p.titulo, p.texto, p.patron, p.mensaje), headers=SH)
        except ReglaErrorError as e:
            return falla(e)

    @router.post("/regla-error/{pid}/rechazar")
    def rechazar(pid: str):
        try:
            regla.rechazar(pid)
        except ReglaErrorError as e:
            return falla(e)
        return JSONResponse({"ok": True}, headers=SH)

    return router
