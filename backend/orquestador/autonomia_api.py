"""Selector de autonomía de una sesión de Claude: Supervisada, Acepta ediciones o Automática.

Subir a Automática pide PIN (antes de buscar la sesión); bajar o ir a Acepta ediciones no. Solo con la
sesión quieta: el cambio relanza Claude con --resume. `/modo-auto` queda como alias de subir a Automática.
"""
import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, ValidationError

from .avisos import SESSION_RE
from .board import find_session_agent
from .dominio import TraspasoError
from .enchufe import NoExiste, Ocupada, TerminalesError
from .enchufe.ids import es_guardian, tipo_de_id
from .guardian import protocolo

log = logging.getLogger(__name__)

NIVELES = ("default", "acceptEdits", "auto")
NIVEL_CON_PIN = "auto"

_ESPERA = "Esperá a que termine"
_PENDIENTE = "Tiene un pedido de permiso pendiente: respondelo primero"
_NO_ENCONTRADA = "sesión no encontrada"


def _detalle_502(motivo: str) -> str:
    if "Actualizá el guardián" in motivo:
        return "Actualizá el guardián para cambiar de nivel"
    if protocolo.MSG_CLAUDE_CERRADO in motivo:
        return "No se pudo cambiar el nivel: Claude quedó cerrado; retomala"
    if protocolo.MSG_VOLVIO_MODO_ANTERIOR in motivo:
        return "No se pudo cambiar el nivel: la sesión volvió al modo anterior"
    return "No se pudo cambiar el nivel"


class ModoAutoBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    pin: str | None = None


class AutonomiaBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    nivel: str
    pin: str | None = None


def build_router(*, dialogos, hub, enchufe) -> APIRouter:
    router = APIRouter()

    async def _verificar_pin(pin: str | None, request: Request) -> JSONResponse | None:
        try:
            await dialogos.verificar_pin(pin, request.client.host if request.client else "?")
        except TraspasoError as exc:
            if exc.status == 401:
                return JSONResponse({"detail": "PIN incorrecto"}, status_code=403)
            headers = {"Retry-After": str(exc.extra["retry_after"])} if "retry_after" in exc.extra else None
            return JSONResponse({"detail": exc.detail}, status_code=exc.status, headers=headers)
        return None

    async def _cambiar(sid: str, nivel: str, pin: str | None, request: Request):
        # El PIN va antes de buscar la sesión: sin él no se revela si un id existe.
        if nivel == NIVEL_CON_PIN:
            rechazo = await _verificar_pin(pin, request)
            if rechazo is not None:
                return rechazo
        if not SESSION_RE.match(sid):
            raise HTTPException(status_code=404, detail=_NO_ENCONTRADA)
        try:
            agent = find_session_agent(await hub.current(), sid)
        except (TerminalesError, OSError, ValueError) as exc:
            log.warning("las terminales no respondieron al cambiar el nivel: %s", exc)
            raise HTTPException(status_code=502, detail="Las terminales no responden")
        pane_id = agent.get("pane_id") if agent else None
        if not agent or not es_guardian(pane_id) or tipo_de_id(pane_id) != "sesion":
            raise HTTPException(status_code=404, detail=_NO_ENCONTRADA)
        if agent.get("kind") != "claude":
            raise HTTPException(status_code=400, detail="solo una sesión de Claude puede cambiar de nivel")
        status = agent.get("status")
        if status == "blocked":
            raise HTTPException(status_code=409, detail=_PENDIENTE)
        if status not in ("idle", "done"):
            raise HTTPException(status_code=409, detail=_ESPERA)

        try:
            await enchufe.cambiar_modo(pane_id, nivel)
        except NoExiste:
            raise HTTPException(status_code=404, detail=_NO_ENCONTRADA)
        except ValueError as exc:
            log.warning("no se pudo cambiar el nivel: %s", exc)
            raise HTTPException(status_code=400, detail="Esa sesión no puede cambiar de nivel")
        except Ocupada:
            raise HTTPException(status_code=409, detail=_ESPERA)
        except (TerminalesError, OSError) as exc:
            log.warning("no se pudo cambiar el nivel (%s): %s", type(exc).__name__, exc)
            raise HTTPException(status_code=502, detail=_detalle_502(str(exc)))
        if hub.estados is not None:
            hub.estados.fijar_modo(pane_id, nivel)
        try:
            await hub.refresh(force=True)
        except (TerminalesError, OSError, ValueError):
            pass
        return {"ok": True, "modo": nivel, "nivel": nivel}

    @router.post("/sesiones/{sid}/autonomia")
    async def sesion_autonomia(sid: str, request: Request):
        try:
            body = AutonomiaBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            # Sin el detalle de pydantic: devolvería el cuerpo recibido, que puede traer el PIN.
            raise HTTPException(status_code=422, detail="cuerpo inválido")
        if body.nivel not in NIVELES:
            raise HTTPException(status_code=422, detail="nivel inválido")
        return await _cambiar(sid, body.nivel, body.pin, request)

    @router.post("/sesiones/{sid}/modo-auto")
    async def sesion_modo_auto(sid: str, request: Request):
        """Alias viejo: subir a Automática. Se saca en la versión siguiente."""
        try:
            body = ModoAutoBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=422, detail="cuerpo inválido")
        return await _cambiar(sid, NIVEL_CON_PIN, body.pin, request)

    return router
