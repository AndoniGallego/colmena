import asyncio
from typing import Optional

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from .board import find_session_agent
from .digest import SESSION_ID
from .enchufe import TerminalesError
from .transcript import DEFAULT_LIMIT, MAX_LIMIT


def build_router(*, hub, subagentes, transcripts) -> APIRouter:
    router = APIRouter()

    @router.get("/sessions/{session_id}/transcript")
    async def transcript(session_id: str, before: Optional[int] = None, limit: int = DEFAULT_LIMIT,
                         desde: Optional[int] = None):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            agent = find_session_agent(await hub.current(), session_id)
        except (TerminalesError, OSError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
        if not agent:
            raise HTTPException(status_code=404, detail="sesión no encontrada")
        page = await asyncio.to_thread(transcripts.page, session_id, before, min(max(limit, 1), MAX_LIMIT), desde)
        if page is None:
            page = await asyncio.to_thread(transcripts.vacia, session_id)
        return {**page, "title": agent["doing"], "status": agent["status"], "pane_id": agent["pane_id"]}

    @router.get("/sessions/{session_id}/subagentes")
    async def subagentes_de(session_id: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        return {"items": await asyncio.to_thread(subagentes.listar, session_id)}

    @router.post("/sessions/{session_id}/seen", status_code=204)
    async def seen(session_id: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            agent = find_session_agent(await hub.current(), session_id)
        except (TerminalesError, OSError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
        if agent is None:
            raise HTTPException(status_code=404, detail="sesión no encontrada")
        hub.mark_seen(session_id)
        return Response(status_code=204)

    @router.post("/sessions/{session_id}/pregunta-vista", status_code=204)
    async def pregunta_vista(session_id: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            agent = find_session_agent(await hub.current(), session_id)
        except (TerminalesError, OSError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
        if agent is None:
            raise HTTPException(status_code=404, detail="sesión no encontrada")
        hub.mark_pregunta_vista(session_id)
        return Response(status_code=204)

    return router
