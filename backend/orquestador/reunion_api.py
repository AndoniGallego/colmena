import asyncio
import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import mostrar as mostrar_mod
from .presencia import DEVICE_RE
from .reunion import TEMA_MAX as REUNION_TEMA_MAX
from .reunion import TEXTO_POST_MAX, ReunionError

log = logging.getLogger(__name__)


class EmpezarReunionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device: str = Field(..., max_length=64)
    repos: list[str] = Field(default_factory=list, max_length=60)
    todos: StrictBool = False
    tema: str = Field("", max_length=REUNION_TEMA_MAX)

class TextoReunionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reunion: str = Field(..., max_length=64)
    device: str = Field(..., max_length=64)
    texto: str = Field(..., min_length=1, max_length=TEXTO_POST_MAX)

class TocarReunionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reunion: str = Field(..., max_length=64)
    linea: str = Field(..., pattern=r"^l\d{1,4}$")

class MostrarReunionBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reunion: str = Field(..., max_length=64)
    device: str = Field(..., pattern=DEVICE_RE.pattern)
    pregunta: str = Field("", max_length=mostrar_mod.PREGUNTA_MOSTRAR_MAX)
    foto: dict
    imagen: dict

class ReunionIdBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reunion: str = Field(..., max_length=64)


def build_router(*, reunion, guia, repos_reunion, ctx_reunion, tctx, lanzar_reunion) -> APIRouter:
    router = APIRouter()

    def error_reunion(exc: ReunionError, no_existe: int = 404) -> HTTPException:
        return HTTPException(status_code=no_existe if exc.status == 404 else exc.status, detail=exc.mensaje)

    def misma_reunion(rid: str) -> None:
        if (reunion.snapshot() or {}).get("reunion") != rid:
            raise HTTPException(status_code=409, detail="No hay una reunión con ese id.")

    @router.get("/reunion/repos")
    async def reunion_repos():
        repos = await asyncio.to_thread(repos_reunion)
        return JSONResponse({"repos": repos, "todos": str(Path.home() / "development")},
                            headers={"Cache-Control": "no-store"})

    @router.post("/reunion/empezar")
    async def reunion_empezar(body: EmpezarReunionBody, request: Request):
        if not DEVICE_RE.match(body.device):
            raise HTTPException(status_code=422, detail="dispositivo inválido")
        permitidas = {r["ruta"] for r in await asyncio.to_thread(repos_reunion)}
        if any(r not in permitidas for r in body.repos):
            raise HTTPException(status_code=422, detail="Ese repo no está en la lista.")
        ctx_reunion[0] = tctx(request)
        try:
            resultado = await reunion.empezar(body.device, list(dict.fromkeys(body.repos)), body.todos, body.tema)
        except ReunionError as exc:
            raise error_reunion(exc) from None
        lanzar_reunion(guia.por_reunion())
        return resultado

    @router.post("/reunion/texto", status_code=202)
    async def reunion_texto(body: TextoReunionBody):
        try:
            reunion.texto(body.reunion, body.device, body.texto)
        except ReunionError as exc:
            raise error_reunion(exc, 409) from None
        return {"ok": True}

    @router.post("/reunion/tocar", status_code=202)
    async def reunion_tocar(body: TocarReunionBody):
        misma_reunion(body.reunion)
        try:
            return {"estado": await reunion.tocar(body.reunion, body.linea)}
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/descartar", status_code=202)
    async def reunion_descartar(body: TocarReunionBody):
        misma_reunion(body.reunion)
        try:
            return {"estado": await reunion.descartar(body.reunion, body.linea)}
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/anotar", status_code=202)
    async def reunion_anotar(body: TocarReunionBody):
        misma_reunion(body.reunion)
        try:
            return await reunion.anotar(body.reunion, body.linea)
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/memoria", status_code=202)
    async def reunion_memoria(body: TocarReunionBody):
        misma_reunion(body.reunion)
        try:
            return await reunion.guardar_en_memoria(body.reunion, body.linea)
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/preguntar-ultimo", status_code=202)
    async def reunion_preguntar_ultimo(body: ReunionIdBody):
        misma_reunion(body.reunion)
        try:
            return {"linea": await reunion.preguntar_ultimo(body.reunion)}
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/mostrar", status_code=202)
    async def reunion_mostrar(body: MostrarReunionBody):
        misma_reunion(body.reunion)
        try:
            imagen = await asyncio.to_thread(mostrar_mod.decodificar_imagen, body.imagen)
            foto = await asyncio.to_thread(mostrar_mod.validar_foto, body.foto)
        except ValueError:
            raise HTTPException(status_code=422, detail="La captura no es válida.") from None
        try:
            return await reunion.mostrar(body.reunion, body.device, body.pregunta, foto, imagen)
        except ReunionError as exc:
            raise error_reunion(exc) from None

    @router.post("/reunion/pausar", status_code=202)
    async def reunion_pausar(body: ReunionIdBody):
        try:
            reunion.pausar(body.reunion)
        except ReunionError as exc:
            raise error_reunion(exc, 409) from None
        return {"ok": True}

    @router.post("/reunion/seguir", status_code=202)
    async def reunion_seguir(body: ReunionIdBody):
        try:
            reunion.seguir(body.reunion)
        except ReunionError as exc:
            raise error_reunion(exc, 409) from None
        return {"ok": True}

    async def _terminar_reunion(rid: str) -> None:
        try:
            await reunion.terminar(rid)
        except ReunionError:
            log.warning("reunión: no pude terminar %s", rid)

    @router.post("/reunion/terminar", status_code=202)
    async def reunion_terminar(body: ReunionIdBody):
        misma_reunion(body.reunion)
        lanzar_reunion(_terminar_reunion(body.reunion))
        return {"ok": True}

    @router.get("/reunion/estado")
    async def reunion_estado():
        return JSONResponse(reunion.snapshot() or None, headers={"Cache-Control": "no-store"})

    return router
