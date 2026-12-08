import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse

from . import uploads as uploads_mod
from . import video as video_mod
from .dominio import TraspasoError

log = logging.getLogger(__name__)


def build_router(uploads_dir: Path, voz, video) -> APIRouter:
    router = APIRouter()

    @router.post("/uploads")
    async def upload(request: Request):
        try:
            res = await uploads_mod.save_upload(request.stream(), request.headers.get("content-type", ""),
                                                uploads_dir)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)
        if res["kind"] == "video":
            video.encolar(uploads_dir / res["id"])
        return res

    def _video(ident: str):
        if uploads_mod.kind_of(ident.rsplit(".", 1)[-1]) != "video":
            return None
        return uploads_mod.upload_path(uploads_dir, ident)

    @router.get("/uploads/{ident}/video")
    async def upload_video(ident: str):
        estado = video.estado(ident) if _video(ident) else None
        if estado is None:
            raise HTTPException(status_code=404, detail="adjunto no encontrado")
        return estado

    @router.get("/uploads/{ident}/poster")
    async def upload_poster(ident: str):
        path = _video(ident)
        estado = video_mod.leer_estado(path) if path else None
        cuadros = (estado or {}).get("cuadros") or []
        poster = video_mod.carpeta_de(path) / video_mod.nombre_cuadro(cuadros[0]) if cuadros else None
        if poster is None or poster.is_symlink() or not poster.is_file():
            raise HTTPException(status_code=404, detail="adjunto no encontrado")
        return FileResponse(poster, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})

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
