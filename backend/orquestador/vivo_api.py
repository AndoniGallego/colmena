from fastapi import APIRouter, WebSocket

from . import auth, terminal_vivo
from . import terminales_acciones as tacc


def build_router(*, abrir_vivo, app_state, cupos_vivo, enchufe, escritura, secret, tacciones, vivo_habilitado) -> APIRouter:
    router = APIRouter()

    def wctx(ws: WebSocket) -> tacc.Ctx:
        client = ws.scope.get("client")
        return tacc.Ctx(
            ip=client[0] if client else "?",
            user=ws.headers.get("tailscale-user-login", "")[:80],
            device=ws.headers.get("user-agent", "")[:80],
            cookie=ws.cookies.get(auth.COOKIE_NAME, ""),
            token="",
        )

    @router.websocket("/api/terminal/{sesion_id}/vivo")
    async def ws_terminal_vivo(websocket: WebSocket, sesion_id: str):
        ctx = wctx(websocket)
        await terminal_vivo.atender(
            websocket,
            sesion_id,
            secret=secret,
            epoch=app_state.epoch,
            habilitado=vivo_habilitado,
            abrir=abrir_vivo,
            cupos=cupos_vivo,
            escritura_habilitada=escritura,
            ventana=tacciones.ventana,
            escribir=enchufe.escribir,
            teclas=enchufe.teclas,
            audit=tacciones.audit,
            ip_cliente=ctx.ip,
            cookie_sesion=ctx.cookie,
        )

    return router
