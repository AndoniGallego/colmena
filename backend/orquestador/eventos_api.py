import asyncio

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from .board import session_activity
from .enchufe import TerminalesError
from .idiomas import idioma_de, traducir_campos
from .presencia import DEVICE_RE
from .sse_gzip import acepta_gzip, comprimir, sse

MAX_SUBSCRIBERS = 10


def build_router(*, atajos_pc, build_cache, build_id, cfg, dist, guia, hub, keepalive, navegador_pc, nudo, push, reunion) -> APIRouter:
    router = APIRouter()



    @router.get("/events")
    async def events(request: Request, cid: str = "", pc: int = 0, vista: str = ""):
        if len(hub.subscribers) >= MAX_SUBSCRIBERS:
            raise HTTPException(status_code=503, detail="demasiados clientes conectados")
        device = cid if DEVICE_RE.match(cid) else ""
        queue = hub.subscribe()
        es_pc = bool(device) and pc == 1
        # La ventana de reunión necesita a la PC para la reunión, pero no atiende pedidos de atajos ni de navegador.
        atiende = es_pc and vista != "reunion"
        idioma = idioma_de(request)

        async def stream():
            last = None
            seen: dict = {}
            if device:
                push.presencia.connect(device)
            if es_pc:
                nudo.pc_conectada(device, queue)
                if atiende:
                    navegador_pc.pc_conectada(device, queue)
                    atajos_pc.pc_conectada(device, queue)
                reunion.pc_volvio(device, queue)
                guia.pc_conectada(device, queue)
            try:
                yield sse("build", {"id": build_id(dist, build_cache)})
                try:
                    first = await hub.current()
                    last = hub.fp_for(first)
                    seen = session_activity(first)
                    yield sse("board", traducir_campos(first, idioma))
                except (TerminalesError, OSError, ValueError):
                    pass
                while True:
                    try:
                        board = await asyncio.wait_for(queue.get(), keepalive())
                    except asyncio.TimeoutError:
                        # Evento con nombre (no comentario) para que el cliente detecte conexiones muertas.
                        yield sse("ping", {"build": build_id(dist, build_cache)})
                        continue
                    if isinstance(board, tuple):
                        yield sse(*board)
                        continue
                    fp = hub.fp_for(board)
                    if fp != last:
                        last = fp
                        yield sse("board", traducir_campos(board, idioma))
                        current = session_activity(board)
                        for session_id, mtime in current.items():
                            if seen.get(session_id) not in (None, mtime):
                                yield sse("session", {"session_id": session_id, "mtime": mtime})
                        seen = current
            finally:
                if es_pc:
                    nudo.pc_desconectada(device, queue)
                    if atiende:
                        navegador_pc.pc_desconectada(device, queue)
                        atajos_pc.pc_desconectada(device, queue)
                    reunion.pc_caida(device, queue)
                    guia.pc_desconectada(device, queue)
                if device:
                    push.presencia.disconnect(device)
                hub.unsubscribe(queue)

        headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
        body = stream()
        if cfg.sse_gzip and acepta_gzip(request.headers.get("accept-encoding", "")):
            body = comprimir(body)
            headers["Content-Encoding"] = "gzip"
            headers["Vary"] = "Accept-Encoding"
        return StreamingResponse(body, media_type="text/event-stream", headers=headers)

    return router
