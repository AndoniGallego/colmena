from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse

MISSING_BUILD = (
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
    "<title>Colmena</title><body style='font-family:system-ui;background:#111;color:#ddd;padding:2rem'>"
    "<h1>Colmena</h1><p>Falta el build del frontend. Corré <code>npm run build</code> en "
    "<code>frontend/</code> y recargá.</p>"
)


def build_router(*, dist) -> APIRouter:
    router = APIRouter()

    @router.api_route(
        "/api/{path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        include_in_schema=False,
    )
    async def api_inexistente(path: str):
        raise HTTPException(status_code=404)

    def _spa_cache_headers(rel: str, *, fallback_index: bool = False) -> Optional[dict]:
        if fallback_index or rel == "index.html" or rel == "sw.js":
            return {"Cache-Control": "no-cache"}
        if rel.startswith("assets/"):
            return {"Cache-Control": "public, max-age=31536000, immutable"}
        return None

    @router.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(status_code=404)
        index = dist / "index.html"
        if not index.is_file():
            return HTMLResponse(MISSING_BUILD)
        target = (dist / path).resolve()
        if path and target.is_file() and dist.resolve() in target.parents:
            hdrs = _spa_cache_headers(path.replace("\\", "/"))
            if hdrs:
                return FileResponse(target, headers=hdrs)
            return FileResponse(target)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})

    return router
