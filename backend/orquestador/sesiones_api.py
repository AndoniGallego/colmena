import asyncio
import re

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from .digest import SESSION_ID
from .dominio import TraspasoError
from .enchufe import NoExiste, TerminalesError
from .enchufe.ids import ID_RE, valido
from .mensaje import ORIGENES_PUBLICOS, MensajeBody, StopBody
from .pregunta_sesion import PreguntaBody
from .traspaso import TraspasoBody
from .variante import proponer

HANDOFF_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}\.md$")


class FocusBody(BaseModel):
    tab_id: str


def build_router(*, digests, enchufe, handoffs_dir, hub, mensajes, pregunta_sesion, traspasos) -> APIRouter:
    router = APIRouter()

    @router.get("/sessions/{session_id}/digest")
    async def digest(session_id: str, turns: int = 8):
        result = await asyncio.to_thread(digests.summary, session_id, min(max(turns, 1), 50))
        if result is None:
            raise HTTPException(status_code=404, detail="transcript no encontrado")
        return result

    @router.post("/focus")
    async def focus(body: FocusBody):
        if not valido(ID_RE, body.tab_id):
            raise HTTPException(status_code=422, detail="tab_id inválido")
        try:
            board = await hub.current()
            workspace_id = next((w["id"] for w in board["workspaces"]
                                 if any(t["id"] == body.tab_id for t in w["tabs"])), None)
            if workspace_id is None:
                raise HTTPException(status_code=404, detail="tab desconocido")
            await enchufe.enfocar(body.tab_id)
        except NoExiste:
            raise HTTPException(status_code=404, detail="tab desconocido")
        except TerminalesError as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
        return {"ok": True}

    @router.get("/handoffs/{name}")
    async def handoff(name: str):
        if not HANDOFF_NAME_RE.match(name):
            raise HTTPException(status_code=404, detail="brief no encontrado")
        base = handoffs_dir.resolve()
        path = (base / name).resolve()
        if path.parent != base or not path.is_file():
            raise HTTPException(status_code=404, detail="brief no encontrado")
        return {"name": name, "text": await asyncio.to_thread(path.read_text, "utf-8", "replace")}

    @router.post("/traspaso/execute")
    async def traspaso_execute(request: Request):
        try:
            body = TraspasoBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await traspasos.execute(body)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.post("/traspaso/variante")
    async def traspaso_variante(request: Request):
        try:
            body = TraspasoBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            message = proponer(body, hub.board or {"workspaces": []}, handoffs_dir)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)
        return {"message": message}

    @router.post("/mensaje/execute")
    async def mensaje_execute(request: Request):
        try:
            body = MensajeBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        if body.origen not in ORIGENES_PUBLICOS:
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await mensajes.execute(body)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.get("/sessions/{session_id}/pregunta")
    async def session_pregunta(session_id: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            return JSONResponse(await pregunta_sesion.leer(session_id), headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.post("/sessions/{session_id}/pregunta/responder")
    async def session_pregunta_responder(session_id: str, request: Request):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            body = PreguntaBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await pregunta_sesion.responder(session_id, body)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.post("/sessions/stop")
    async def session_stop(request: Request):
        try:
            body = StopBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        try:
            return await mensajes.stop(body)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    return router
