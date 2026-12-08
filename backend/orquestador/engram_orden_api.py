import asyncio

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from .idiomas import idioma_de, traducir_campos
from .engram_orden import OrdenError, OrdenMemorias


class FijarBody(BaseModel):
    fijar: bool


class ArchivarBody(BaseModel):
    dias: int = 30


class BorradorBody(BaseModel):
    ids: list[int]


class JuntarBody(BaseModel):
    ids: list[int]
    titulo: str
    contenido: str
    tipo: str
    fingerprint: str


def _http(e: OrdenError) -> HTTPException:
    return HTTPException(status_code=e.status, detail=e.detalle)


def build_router(orden: OrdenMemorias) -> APIRouter:
    router = APIRouter()
    sin_cache = {"Cache-Control": "no-store"}

    async def correr(fn, *args):
        try:
            return await asyncio.to_thread(fn, *args)
        except OrdenError as e:
            raise _http(e)

    @router.get("/memoria/engram")
    async def panorama(dias: int = Query(30, ge=7, le=365)):
        return JSONResponse(await correr(orden.panorama, dias), headers=sin_cache)

    @router.get("/memoria/engram/buscar")
    async def buscar(q: str = ""):
        return JSONResponse({"items": await correr(orden.buscar, q)}, headers=sin_cache)

    @router.post("/memoria/engram/{ident}/fijar")
    async def fijar(ident: int, body: FijarBody):
        await correr(orden.fijar, ident, body.fijar)
        return {"ok": True}

    @router.post("/memoria/engram/{ident}/revisada")
    async def revisada(ident: int):
        await correr(orden.revisada, ident)
        return {"ok": True}

    @router.post("/memoria/engram/{ident}/descartar")
    async def descartar(ident: int):
        await correr(orden.descartar, ident)
        return {"ok": True}

    @router.post("/memoria/engram/archivar")
    async def archivar(body: ArchivarBody):
        if not 7 <= body.dias <= 365:
            raise HTTPException(status_code=422, detail="días fuera de rango")
        return await correr(orden.archivar_resumenes, body.dias)

    @router.post("/memoria/engram/parecidas")
    async def parecidas(request: Request):
        try:
            return traducir_campos(await orden.parecidas(), idioma_de(request), campos=("nota",))
        except OrdenError as e:
            raise _http(e)

    @router.post("/memoria/engram/borrador")
    async def borrador(body: BorradorBody, request: Request):
        try:
            return traducir_campos(await orden.borrador(body.ids), idioma_de(request), campos=("nota",))
        except OrdenError as e:
            raise _http(e)

    @router.post("/memoria/engram/juntar")
    async def juntar(body: JuntarBody):
        return await correr(orden.confirmar, body.ids, body.titulo, body.contenido, body.tipo, body.fingerprint)

    return router
