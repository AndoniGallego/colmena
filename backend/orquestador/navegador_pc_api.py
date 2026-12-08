"""Rutas que usa la app de la PC: responder un pedido del Navegador y avisar que Ando tocó Frenar."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .avisos_api import NUDO_PID_RE
from .navegador_pc import NavegadorStore
from .presencia import DEVICE_RE


class NavegadorRespuestaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(..., pattern=NUDO_PID_RE.pattern)
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    token: str = Field(..., min_length=1, max_length=64)
    resultado: dict


class NavegadorFrenarBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., pattern=DEVICE_RE.pattern)


def build_router(navegador_pc: NavegadorStore) -> APIRouter:
    router = APIRouter()

    @router.post("/navegador/respuesta")
    async def navegador_respuesta(body: NavegadorRespuestaBody):
        if not navegador_pc.resolver(body.id, body.device, body.token, body.resultado):
            raise HTTPException(status_code=404, detail="Pedido desconocido")
        return {"ok": True}

    @router.post("/navegador/frenar")
    async def navegador_frenar(body: NavegadorFrenarBody):
        if not navegador_pc.frenar(body.device):
            raise HTTPException(status_code=403, detail="No es la PC conectada")
        return {"ok": True}

    return router
