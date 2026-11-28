import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from . import uploads as uploads_mod
from .dominio import TraspasoError

log = logging.getLogger(__name__)


def build_router(uploads_dir: Path, voz) -> APIRouter:
    router = APIRouter()

    @router.post("/uploads")
    async def upload(request: Request):
        try:
            return await uploads_mod.save_upload(request.stream(), request.headers.get("content-type", ""),
                                                 uploads_dir)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.get("/uploads/{ident}")
    async def upload_get(ident: str):
        path = uploads_mod.upload_path(uploads_dir, ident)
        if path is None:
            raise HTTPException(status_code=404, detail="adjunto no encontrado")
        inline = uploads_mod.kind_of(ident.rsplit(".", 1)[-1]) != "text"
        return FileResponse(path, media_type=uploads_mod.media_type(ident), filename=ident,
                            content_disposition_type="inline" if inline else "attachment",
                            headers={"Cache-Control": "private, max-age=3600"})

    @router.get("/voz/estado")
    async def voz_estado():
        return voz.estado()

    @router.post("/voz/transcribir")
    async def voz_transcribir(request: Request):
        try:
            return await voz.transcribe(request.stream(), request.headers.get("content-type", ""))
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    return router
