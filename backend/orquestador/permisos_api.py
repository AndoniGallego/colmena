from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError

from .dialogos import RespuestaBody
from .digest import SESSION_ID
from .dominio import TraspasoError
from .estado_sesiones import agentes_del_tablero
from .ganchos.ajustes import desde_app_efectivo, origen_desde_app, permisos_espera
from .permisos import PermisoError
from .uso_claude import nombres_herdr


class DecidirBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    accion: Literal["permitir", "rechazar", "siempre"]
    motivo: str | None = Field(None, max_length=2000)
    pin: str | None = None
    huella_regla: str | None = None


class AjustesPermisosBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    desde_app: StrictBool
    pin: str | None = None


def _respuesta_pin(exc: TraspasoError) -> JSONResponse:
    # 401 desloguea al front: un PIN incorrecto acá no es una sesión vencida.
    if exc.status == 401:
        return JSONResponse({"detail": "PIN incorrecto"}, status_code=403)
    headers = {"Retry-After": str(exc.extra["retry_after"])} if "retry_after" in exc.extra else None
    return JSONResponse({"detail": exc.detail}, status_code=exc.status, headers=headers)


def _ajustes(state, cfg) -> dict:
    valor = state.permisos_desde_app()
    return {
        "desde_app": desde_app_efectivo(cfg, valor),
        "origen": origen_desde_app(valor),
        "espera": permisos_espera(cfg),
    }


def build_router(*, dialogos, hub, permisos, state, cfg, emit_all) -> APIRouter:
    router = APIRouter()

    @router.get("/sessions/{session_id}/dialog")
    async def session_dialog(session_id: str):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        try:
            return await dialogos.read(session_id)
        except TraspasoError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)

    @router.get("/permisos")
    def permisos_listar():
        return {"pedidos": permisos.listar()}

    @router.get("/permisos/ajustes")
    def permisos_ajustes_get():
        return _ajustes(state, cfg)

    @router.put("/permisos/ajustes")
    async def permisos_ajustes_put(request: Request):
        try:
            body = AjustesPermisosBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            # Sin el detalle de pydantic: devolvería el cuerpo recibido, que puede traer el PIN.
            raise HTTPException(status_code=422, detail="cuerpo inválido")
        if body.desde_app:
            try:
                await dialogos.verificar_pin(body.pin, request.client.host if request.client else "?")
            except TraspasoError as exc:
                return _respuesta_pin(exc)
        state.set_permisos_desde_app(body.desde_app)
        ajustes = _ajustes(state, cfg)
        emit_all("permisos_ajustes", ajustes)
        return ajustes

    @router.get("/permisos/registro")
    def permisos_registro():
        board = hub.board
        nombres = nombres_herdr(board)
        items = []
        for row in permisos.auditoria.leer_clasificados():
            pane_id = row.get("pane_id")
            session_id = row.get("session_id")
            sesion = None
            if pane_id and session_id and board:
                for agent in agentes_del_tablero(board):
                    if agent.get("pane_id") == pane_id and agent.get("session_id") == session_id:
                        sesion = nombres.get(session_id)
                        break
            items.append({**row, "sesion": sesion})
        return {"items": items}

    @router.post("/permisos/{pedido_id}/decidir")
    async def permisos_decidir(pedido_id: str, body: DecidirBody, request: Request):
        if body.accion == "siempre":
            try:
                await dialogos.verificar_pin(
                    body.pin, request.client.host if request.client else "?"
                )
            except TraspasoError as exc:
                headers = (
                    {"Retry-After": str(exc.extra["retry_after"])}
                    if "retry_after" in exc.extra
                    else None
                )
                return JSONResponse(
                    {"detail": exc.detail}, status_code=exc.status, headers=headers
                )
        try:
            return await permisos.decidir(
                pedido_id, body.accion, body.motivo, body.huella_regla
            )
        except PermisoError as exc:
            return JSONResponse({"detail": exc.detalle}, status_code=exc.status)
        except TraspasoError as exc:
            headers = (
                {"Retry-After": str(exc.extra["retry_after"])}
                if "retry_after" in exc.extra
                else None
            )
            return JSONResponse(
                {"detail": exc.detail}, status_code=exc.status, headers=headers
            )

    @router.post("/sessions/dialog/answer")
    async def dialog_answer(request: Request):
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise HTTPException(status_code=415, detail="Content-Type debe ser application/json")
        try:
            body = RespuestaBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            # Sin el detalle de pydantic: devolvería el cuerpo recibido, que puede traer el PIN.
            raise HTTPException(status_code=422, detail="cuerpo inválido")
        try:
            return await dialogos.answer(body, request.client.host if request.client else "?")
        except TraspasoError as exc:
            headers = {"Retry-After": str(exc.extra["retry_after"])} if "retry_after" in exc.extra else None
            return JSONResponse({"detail": exc.detail}, status_code=exc.status, headers=headers)

    return router
