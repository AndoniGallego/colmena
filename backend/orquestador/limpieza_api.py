import asyncio
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError

from .cierre import CierreBody, PreviewBody
from .dominio import TraspasoError
from .enchufe import TerminalesError
from .idiomas import idioma_de, traducir_campos
from .estado_sesiones import agentes_del_tablero
from .sse_gzip import sse

MAX_LOTE = 12


class _ReleasingStream(StreamingResponse):
    """Libera el lote pase lo que pase: si el cliente se va antes del primer byte, el generador nunca arranca."""

    def __init__(self, content, release, **kwargs):
        super().__init__(content, **kwargs)
        self._release = release

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._release()


class LimpiezaItem(BaseModel):
    tipo: Literal["tab", "workspace"]
    target_id: str = Field(..., max_length=64)


class LimpiezaPreviewBody(BaseModel):
    items: list[LimpiezaItem] = Field(..., max_length=MAX_LOTE)


class LimpiezaEjecutarItem(LimpiezaItem):
    id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{8,64}$")
    huella: str = Field(..., max_length=128)


class LimpiezaEjecutarBody(BaseModel):
    lote_id: str = Field(..., pattern=r"^[A-Za-z0-9_-]{8,64}$")
    dias: Optional[int] = Field(None, ge=1, le=90)
    items: list[LimpiezaEjecutarItem] = Field(..., min_length=1, max_length=MAX_LOTE)
    sin_guardar: bool = False


def build_router(*, cierres, guardado, hub, limpieza, copias_huerfanas) -> APIRouter:
    router = APIRouter()

    @router.get("/limpieza/candidatos")
    async def limpieza_candidatos(dias: Optional[int] = None):
        if dias is not None and not 1 <= dias <= 90:
            raise HTTPException(status_code=422, detail="dias fuera de rango")
        try:
            return await limpieza.candidatos(dias)
        except (TerminalesError, TraspasoError):
            raise HTTPException(status_code=502, detail="Las terminales no responden")

    @router.get("/limpieza/copias")
    async def limpieza_copias():
        abiertos = {a.get("cwd") for a in agentes_del_tablero(hub.board or {}) if a.get("cwd")}
        return {"copias": await copias_huerfanas(abiertos)}

    @router.post("/limpieza/preview")
    async def limpieza_preview(request: Request):
        try:
            body = LimpiezaPreviewBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        out = []
        for item in body.items:
            try:
                out.append({"tipo": item.tipo, "target_id": item.target_id,
                            "preview": await cierres.preview(PreviewBody(tipo=item.tipo, target_id=item.target_id))})
            except TraspasoError as exc:
                out.append({"tipo": item.tipo, "target_id": item.target_id, "error": exc.detail, **exc.extra})
        return out

    @router.post("/limpieza/ejecutar")
    async def limpieza_ejecutar(request: Request):
        idioma = idioma_de(request)
        try:
            body = LimpiezaEjecutarBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=400, detail="cuerpo inválido")
        if limpieza.lote_activo:
            raise HTTPException(status_code=409, detail="ya hay una limpieza en curso")
        limpieza.lote_activo = True

        async def close_one(item: LimpiezaEjecutarItem) -> dict:
            """Sin guardado (a pedido del usuario): se cierra de a uno, como antes."""
            try:
                if not await limpieza.sigue_siendo_candidato(item.tipo, item.target_id, body.dias):
                    return {"target_id": item.target_id, "ok": False, "salteado": True,
                            "error": "Cambió, revisalo de nuevo"}
                result = await guardado.iniciar_uno(CierreBody(
                    id=item.id, tipo=item.tipo, target_id=item.target_id, huella=item.huella, origen="limpieza",
                    lote_id=body.lote_id), sin_guardar=True)
                return {"target_id": item.target_id, "ok": True, "sesiones": result.get("sesiones", [])}
            except TraspasoError as exc:
                return {"target_id": item.target_id, "ok": False, "salteado": True, "error": exc.detail}
            except (TerminalesError, ValueError):
                return {"target_id": item.target_id, "ok": False, "salteado": True, "error": "No pude revisarlo"}

        async def stream_sin_guardar():
            cerrados = salteados = 0
            try:
                for item in body.items:
                    if await request.is_disconnected():
                        break
                    task = asyncio.ensure_future(close_one(item))
                    try:
                        result = await asyncio.shield(task)
                    except asyncio.CancelledError:
                        await asyncio.gather(task, return_exceptions=True)
                        raise
                    cerrados += 1 if result["ok"] else 0
                    salteados += 0 if result["ok"] else 1
                    yield sse("item", traducir_campos(result, idioma))
                yield sse("fin", {"cerrados": cerrados, "salteados": salteados})
            finally:
                limpieza.lote_activo = False

        def resultado_item(item: LimpiezaEjecutarItem, target: dict) -> dict:
            if target["estado"] == "cerrado":
                return {"target_id": item.target_id, "ok": True, "sesiones": (target.get("resultado") or {}).get("sesiones", [])}
            return {"target_id": item.target_id, "ok": False, "salteado": True,
                    "error": target["error"] or "No se cerró: revisalo"}

        async def stream_con_guardado():
            """Un solo lote para toda la limpieza (spec 20.3 / 16): un pedido a todas las sesiones, un timeout, y la
            hoja ve el estado "guardando" por el evento `guardando`. Nunca cierra por vencimiento: lo decide el usuario."""
            cerrados = salteados = 0
            emitidos: set = set()
            por_id = {i.id: i for i in body.items}
            lote_id = body.lote_id
            cola: asyncio.Queue = asyncio.Queue()
            tarea = None
            try:
                entradas = []
                for item in body.items:
                    try:
                        if await limpieza.sigue_siendo_candidato(item.tipo, item.target_id, body.dias):
                            entradas.append((item.id, CierreBody(
                                id=item.id, tipo=item.tipo, target_id=item.target_id, huella=item.huella,
                                origen="limpieza", lote_id=body.lote_id), item.huella))
                            continue
                        error = "Cambió, revisalo de nuevo"
                    except (TerminalesError, TraspasoError, ValueError):
                        error = "No pude revisarlo"
                    salteados += 1
                    yield sse("item", traducir_campos({"target_id": item.target_id, "ok": False, "salteado": True, "error": error}, idioma))
                if entradas:
                    tarea = asyncio.ensure_future(guardado.iniciar_tanda(
                        lote_id, entradas, origen="limpieza", listener=lambda l: cola.put_nowait(l.public())))
                    tarea.add_done_callback(lambda t: cola.put_nowait(None))
                while entradas:
                    pub = await cola.get()
                    if pub is None:
                        if tarea.cancelled() or tarea.exception() is not None:
                            for key, _cuerpo, _h in entradas:
                                if key not in emitidos:
                                    salteados += 1
                                    yield sse("item", traducir_campos({"target_id": por_id[key].target_id, "ok": False,
                                                                           "salteado": True, "error": "No pude revisarlo"}, idioma))
                            break
                        continue
                    yield sse("guardando", traducir_campos(pub, idioma))
                    for target in pub["targets"]:
                        if target["key"] in emitidos or target["estado"] not in ("cerrado", "error", "cancelado"):
                            continue
                        emitidos.add(target["key"])
                        result = resultado_item(por_id[target["key"]], target)
                        cerrados += 1 if result["ok"] else 0
                        salteados += 0 if result["ok"] else 1
                        yield sse("item", traducir_campos(result, idioma))
                    if pub["terminado"]:
                        break
                yield sse("fin", {"cerrados": cerrados, "salteados": salteados})
            finally:
                if tarea is not None and not tarea.done():
                    tarea.cancel()
                actual = guardado.lote(lote_id)
                if actual is not None and not actual.terminado:
                    guardado.cancelar(lote_id)
                limpieza.lote_activo = False

        stream = stream_sin_guardar if body.sin_guardar else stream_con_guardado

        def release() -> None:
            limpieza.lote_activo = False

        return _ReleasingStream(stream(), release, media_type="text/event-stream",
                                headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    return router
