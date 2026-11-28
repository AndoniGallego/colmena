import asyncio
import logging
import time
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from . import guia as guia_mod
from . import mostrar as mostrar_mod
from .guia import GuiaError
from .presencia import DEVICE_RE

log = logging.getLogger(__name__)


class PedirGuiaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    pregunta: str = Field(..., max_length=guia_mod.PREGUNTA_MAX)
    foto: dict
    imagen: dict
    ms_pc: Optional[StrictInt] = Field(None, ge=0, le=600_000)

class SiguienteGuiaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    foto: dict
    imagen: dict
    ms_pc: Optional[StrictInt] = Field(None, ge=0, le=600_000)

class SalirGuiaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., pattern=DEVICE_RE.pattern)


def build_router(guia) -> APIRouter:
    router = APIRouter()

    def error_guia(exc: GuiaError) -> HTTPException:
        return HTTPException(status_code=exc.status, detail={"codigo": exc.codigo, "mensaje": exc.mensaje})

    async def captura_guia(foto_raw: dict, imagen_raw: dict) -> tuple:
        try:
            imagen = await asyncio.to_thread(mostrar_mod.decodificar_imagen, imagen_raw)
            foto = await asyncio.to_thread(mostrar_mod.validar_foto, foto_raw)
        except ValueError:
            raise HTTPException(status_code=422, detail={"codigo": "invalida",
                                                         "mensaje": "La captura no es válida."}) from None
        return foto, imagen

    async def correr_guia(coro):
        try:
            return await coro
        except GuiaError as exc:
            raise error_guia(exc) from None
        except OSError:
            # guardar_captura no pudo escribir (disco, enlace): la guía ya se limpió sola.
            log.exception("guía: no pude guardar la captura")
            raise HTTPException(status_code=500, detail={"codigo": "fallo",
                                                         "mensaje": "No pude guardar la captura."}) from None

    @router.post("/guia/pedir", status_code=202)
    async def guia_pedir(body: PedirGuiaBody):
        recibido = time.monotonic()
        if not body.pregunta.strip():
            raise error_guia(GuiaError(422, "sin_pregunta", guia_mod.SIN_PREGUNTA))
        foto, imagen = await captura_guia(body.foto, body.imagen)
        return await correr_guia(guia.pedir(body.device, body.pregunta, foto, imagen,
                                            pc_ms=body.ms_pc, recibido=recibido))

    @router.post("/guia/siguiente", status_code=202)
    async def guia_siguiente(body: SiguienteGuiaBody):
        recibido = time.monotonic()
        foto, imagen = await captura_guia(body.foto, body.imagen)
        return await correr_guia(guia.siguiente(body.device, foto, imagen, pc_ms=body.ms_pc, recibido=recibido))

    @router.post("/guia/salir")
    async def guia_salir(body: SalirGuiaBody):
        await correr_guia(guia.salir(body.device))
        return {"ok": True}

    return router
