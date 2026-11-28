import asyncio
from time import time as _ahora

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from .statusline import ctx_dir
from .uso_claude import nombres_herdr, read_limits


def build_router(*, hub, uso_claude) -> APIRouter:
    router = APIRouter()

    @router.get("/uso/claude")
    async def uso_claude_endpoint():
        nombres = nombres_herdr(hub.board)
        return JSONResponse(await asyncio.to_thread(uso_claude.summary, nombres), headers={"Cache-Control": "no-store"})

    def uso_limites_actuales():
        return read_limits(ctx_dir(), _ahora()) or {"sin_datos": True}

    @router.get("/uso/limites")
    async def uso_limites():
        return JSONResponse(await asyncio.to_thread(uso_limites_actuales), headers={"Cache-Control": "no-store"})

    return router
