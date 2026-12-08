"""Rutas de los atajos de la app de Windows: Ajustes pide cambiarlos y la PC contesta o informa."""

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .atajos_pc import ATAJO_RE, AtajosPcError, AtajosPcStore
from .avisos_api import NUDO_PID_RE
from .presencia import DEVICE_RE


class CambiarBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accion: Literal["notas", "notch", "colmena", "guia"]
    atajo: str = Field(..., pattern=ATAJO_RE.pattern)


class RespuestaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(..., pattern=NUDO_PID_RE.pattern)
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    token: str = Field(..., min_length=1, max_length=64)
    resultado: dict


class InformeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    atajos: object


def build_router(atajos_pc: AtajosPcStore) -> APIRouter:
    router = APIRouter()

    @router.get("/atajos-pc")
    async def atajos_pc_get():
        return atajos_pc.estado()

    @router.post("/atajos-pc/cambiar")
    async def atajos_pc_cambiar(body: CambiarBody):
        try:
            return await atajos_pc.cambiar(body.accion, body.atajo)
        except AtajosPcError as e:
            return {"codigo": e.codigo}

    @router.post("/atajos-pc/respuesta")
    async def atajos_pc_respuesta(body: RespuestaBody):
        if not atajos_pc.resolver(body.id, body.device, body.token, body.resultado):
            raise HTTPException(status_code=404, detail="Pedido desconocido")
        return {"ok": True}

    @router.post("/atajos-pc/informe")
    async def atajos_pc_informe(body: InformeBody):
        try:
            if not atajos_pc.informar(body.device, body.atajos):
                raise HTTPException(status_code=403, detail="No es la PC conectada")
        except ValueError:
            raise HTTPException(status_code=422, detail="Informe inválido") from None
        return {"ok": True}

    return router
