import logging
import re
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, model_validator

from .avisos import KIND_RE as AVISO_KIND_RE
from .avisos import MENSAJE_RE as AVISO_MENSAJE_RE
from .avisos import MR_RE as AVISO_MR_RE
from .avisos import PANE_RE as AVISO_PANE_RE
from .avisos import SESSION_RE
from .idiomas import idioma_de
from .estado_sesiones import agentes_del_tablero
from .presencia import DEVICE_RE
from .avisos_foco import HORA_RE, hasta_desde_hora
from .push import POLITICA, NOTCH_PRUEBA_KINDS, traducir_aviso, EndpointBody, SubscribeBody, TestBody, endpoint_allowed

log = logging.getLogger(__name__)


class FocoBody(BaseModel):
    """Prender el foco (con hora de fin opcional, HH:MM local) o salir de él."""
    model_config = ConfigDict(extra="forbid")
    activo: StrictBool
    hasta: Optional[str] = Field(default=None, pattern=HORA_RE.pattern)
    # Zona del navegador en minutos respecto de UTC (UTC-3 = -180): la hora de fin es la de su reloj.
    tz_min: Optional[StrictInt] = Field(default=None, ge=-840, le=840)


class AvisoPruebaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: str = Field(..., max_length=20)
    destino: Literal["notch", "celu"]


class LeidosBody(BaseModel):
    """Una marca general (`hasta`) o los avisos de un único destino."""
    model_config = ConfigDict(extra="forbid")
    hasta: Optional[StrictInt] = Field(default=None, ge=0)
    session_id: Optional[str] = Field(default=None, pattern=SESSION_RE.pattern)
    pane_id: Optional[str] = Field(default=None, pattern=AVISO_PANE_RE.pattern)
    kind: Optional[str] = Field(default=None, pattern=AVISO_KIND_RE.pattern)
    mr: Optional[str] = Field(default=None, pattern=AVISO_MR_RE.pattern)
    mensaje: Optional[str] = Field(default=None, pattern=AVISO_MENSAJE_RE.pattern)
    endpoint: Optional[str] = Field(default=None, max_length=1024)

    @model_validator(mode="after")
    def _uno_solo(self):
        if sum(v is not None for v in (self.hasta, self.session_id, self.pane_id, self.kind, self.mr, self.mensaje)) != 1:
            raise ValueError("indicá una sola condición")
        return self


class PresenciaBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    visible: StrictBool
    device: str = Field(pattern=DEVICE_RE.pattern)
    mirando: Optional[str] = Field(None, pattern=r"^[A-Za-z0-9_-]{1,128}$")
    escritorio: Optional[StrictBool] = None
    endpoint: Optional[str] = Field(None, max_length=1024)


PC_PID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class AbrirEnPcBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pane_id: str = Field(..., pattern=AVISO_PANE_RE.pattern)
    titulo: str = Field("", max_length=200)


def build_router(*, push, hub, mrs, pc_objetivo, enviar_cierre_dia, diario=None) -> APIRouter:
    router = APIRouter()

    @router.get("/avisos")
    async def avisos_list(request: Request, limite: int = 50, antes: int = 0, incluir_prueba: bool = False):
        pagina = push.avisos.page(limite, antes, incluir_prueba=incluir_prueba)
        idioma = idioma_de(request)
        if idioma != "es":
            pagina = {**pagina, "items": [{**a, "titulo": traducir_aviso(a["titulo"], idioma),
                                           "cuerpo": traducir_aviso(a["cuerpo"], idioma)} for a in pagina["items"]]}
        return JSONResponse(pagina, headers={"Cache-Control": "no-store"})

    @router.get("/avisos/foco")
    async def avisos_foco():
        await push.revisar_foco()
        return JSONResponse(push.foco.estado(), headers={"Cache-Control": "no-store"})

    @router.post("/avisos/foco")
    async def avisos_foco_poner(body: FocoBody):
        if body.activo:
            hasta = hasta_desde_hora(body.hasta, push.wall(), body.tz_min) if body.hasta else None
            push.poner_foco(True, hasta)
            return push.foco.estado()
        resumen = await push.salir_foco()
        return {**push.foco.estado(), "resumen": resumen}

    @router.post("/avisos/foco/resumen-visto")
    async def avisos_foco_resumen_visto():
        push.foco.descartar_resumen()
        return {"ok": True}

    @router.post("/avisos/prueba")
    async def avisos_prueba(body: AvisoPruebaBody):
        if body.kind not in push.prueba_kinds():
            raise HTTPException(status_code=422, detail="kind inválido")
        if body.destino == "notch":
            if body.kind not in NOTCH_PRUEBA_KINDS:
                raise HTTPException(status_code=422, detail="este tipo solo va al celular")
            entry = push.prueba_aviso_notch(body.kind)
            return {"ok": True, "id": entry["id"]}
        if not push.active:
            raise HTTPException(status_code=404, detail="no hay dispositivos suscriptos")
        enviados = await push.prueba_push_celu(body.kind)
        if not enviados:
            raise HTTPException(status_code=502, detail="no se pudo enviar el aviso")
        return {"ok": True}

    @router.post("/avisos/leidos")
    async def avisos_leidos(body: LeidosBody):
        excluir = body.endpoint or ""
        if body.kind is not None and body.kind not in push.avisos.kinds:
            raise HTTPException(status_code=422, detail="kind inválido")
        if body.hasta is not None:
            return {"ok": True, "no_leidos": push.marcar(hasta=body.hasta, excluir=excluir)}
        return {"ok": True, "no_leidos": push.marcar(excluir=excluir, session_id=body.session_id or "",
                                                      pane_id=body.pane_id or "", kind=body.kind or "",
                                                      mr=body.mr or "", mensaje=body.mensaje or "")}

    @router.post("/presencia")
    async def presencia(body: PresenciaBody):
        endpoint = body.endpoint if body.endpoint and endpoint_allowed(body.endpoint) else None
        push.presencia.report(body.device, body.visible, body.mirando, escritorio=body.escritorio,
                              endpoint=endpoint)
        if body.visible:
            mrs.nudge()
            # El "Buen día" solo lo dispara Colmena visible en un escritorio con el notch conectado (no el celu):
            # el notch es el único cliente que abre el SSE con pc=1 (`navegador_pc.pc_conectada`).
            if diario is not None and body.escritorio is True and pc_objetivo() is not None:
                diario.al_visible()
        return {"ok": True}

    @router.get("/notch/destino")
    async def notch_destino():
        sid = push.presencia.destino()
        vivas = {a.get("session_id") for a in agentes_del_tablero(hub.board)}
        return {"session_id": sid if sid and sid in vivas else None}

    @router.post("/abrir-en-pc")
    async def abrir_en_pc(body: AbrirEnPcBody):
        if not push.presencia.hay_escritorio():
            return {"ok": False, "motivo": "sin_pc"}
        payload = {"pane_id": body.pane_id, "titulo": body.titulo}
        for queue in list(hub.subscribers):
            hub._offer(queue, ("abrir_terminal", payload))
        return {"ok": True}

    @router.get("/push/key")
    async def push_key():
        return {"key": push.keys.public}

    @router.post("/push/subscribe")
    async def push_subscribe(body: SubscribeBody):
        if not endpoint_allowed(body.subscription.endpoint):
            raise HTTPException(status_code=400, detail="endpoint de push no permitido")
        entry = {"endpoint": body.subscription.endpoint, "keys": body.subscription.keys.model_dump(),
                 "device": body.device.strip(), "prefs": body.prefs.model_dump(), "idioma": body.idioma, "politica": POLITICA}
        if not push.store.upsert(entry):
            raise HTTPException(status_code=409, detail="demasiados dispositivos suscriptos")
        hub.set_keep_alive(True)
        return {"ok": True}

    @router.post("/push/unsubscribe")
    async def push_unsubscribe(body: EndpointBody):
        removed = push.store.remove(body.endpoint)
        hub.set_keep_alive(push.active)
        return {"ok": removed}

    @router.post("/push/test")
    async def push_test(body: TestBody):
        if not push.active:
            raise HTTPException(status_code=404, detail="no hay dispositivos suscriptos")
        if not await push.send_test(body.endpoint):
            raise HTTPException(status_code=502, detail="no se pudo enviar el aviso")
        return {"ok": True}

    @router.post("/push/cierre/test")
    async def push_cierre_test(body: TestBody):
        if not push.active:
            raise HTTPException(status_code=404, detail="no hay dispositivos suscriptos")
        if body.endpoint is None:
            raise HTTPException(status_code=422, detail="falta el dispositivo")
        if not await enviar_cierre_dia(body.endpoint):
            raise HTTPException(status_code=422, detail="hoy no hay nada para cerrar")
        return {"ok": True}

    return router
