import asyncio

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from . import auth
from . import terminales_acciones as tacc
from .comando_sesion import ComandoLibreBody, ComandoSesionBody
from .digest import SESSION_ID
from .dominio import TraspasoError


def tctx(request: Request) -> tacc.Ctx:
    return tacc.Ctx(ip=request.client.host if request.client else "?",
                    user=request.headers.get("tailscale-user-login", "")[:80],
                    device=request.headers.get("user-agent", "")[:80],
                    cookie=request.cookies.get(auth.COOKIE_NAME, ""),
                    token=request.headers.get(tacc.HEADER_TOKEN, ""))


def tfail(exc: TraspasoError) -> JSONResponse:
    headers = {"Retry-After": str(exc.extra["retry_after"])} if "retry_after" in exc.extra else None
    cuerpo = {"detail": exc.detail, **{k: exc.extra[k] for k in ("codigo", "confianza") if k in exc.extra}}
    return JSONResponse(cuerpo, status_code=exc.status, headers=headers)


async def tbody(request: Request, model):
    # Sin el detalle de pydantic: devolvería el cuerpo recibido.
    try:
        return model.model_validate(await request.json())
    except (ValidationError, ValueError):
        raise HTTPException(status_code=400, detail="cuerpo inválido")


def build_router(*, comando_sesion, escritura, pegar_mensajes_nuevos, tacciones, terminales, vivo_habilitado) -> APIRouter:
    router = APIRouter()

    @router.get("/terminales/{pane_id}/salida")
    async def terminal_salida(pane_id: str, rev: str = ""):
        if len(rev) > 64:
            raise HTTPException(status_code=400, detail="rev inválido")
        try:
            data = await terminales.salida(pane_id, rev)
        except TraspasoError as exc:
            headers = {"Retry-After": str(exc.extra["retry_after"])} if "retry_after" in exc.extra else None
            return JSONResponse({"detail": exc.detail}, status_code=exc.status, headers=headers)
        return JSONResponse(data, headers={"Cache-Control": "no-store"})

    @router.get("/terminales/config")
    async def terminales_config():
        body = dict(tacciones.config())
        body["vivo"] = vivo_habilitado()
        return JSONResponse(body, headers={"Cache-Control": "no-store"})

    @router.get("/terminales/auditoria")
    async def terminales_auditoria(limit: int = 20):
        return JSONResponse(tacciones.entradas(limit), headers={"Cache-Control": "no-store"})

    @router.get("/terminales/carpetas")
    async def terminales_carpetas():
        return JSONResponse(await tacciones.carpetas_disponibles(), headers={"Cache-Control": "no-store"})

    @router.post("/terminales/preview")
    async def terminales_preview(request: Request):
        body = await tbody(request, tacc.PreviewBody)
        try:
            return JSONResponse(await tacciones.preview(body), headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/nueva")
    async def terminales_nueva(request: Request):
        body = await tbody(request, tacc.NuevaBody)
        try:
            return JSONResponse(await tacciones.nueva(tctx(request), body), headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/nueva-tarea")
    async def terminales_nueva_tarea(request: Request):
        body = await tbody(request, tacc.NuevaTareaBody)
        try:
            creado = await tacciones.nueva_tarea(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)
        sin_pegar = [] if creado.get("repetido") else \
            await pegar_mensajes_nuevos(creado, f"ntm-{body.id[:40]}", body.nombre or creado["tarea"])
        out = {"ok": True, "pane_id": creado["pane_id"], "ruta": creado["ruta"], "rama": creado["rama"]}
        if sin_pegar:
            out["pegado"] = False
        if "preparar" in creado:
            out["preparar"] = creado["preparar"]
        return JSONResponse(out, headers={"Cache-Control": "no-store"})

    @router.post("/terminales/nueva-tarea/confiar")
    async def terminales_confiar_preparar(request: Request):
        body = await tbody(request, tacc.ConfiarPrepararBody)
        try:
            return JSONResponse(await tacciones.confiar_preparar(tctx(request), body),
                                headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/nueva-tarea/borrar-copia")
    async def terminales_borrar_copia(request: Request):
        body = await tbody(request, tacc.BorrarCopiaBody)
        try:
            return JSONResponse(await tacciones.borrar_copia(tctx(request), body), headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.get("/sesiones/viejas")
    async def sesiones_viejas_list(q: str = ""):
        return JSONResponse(
            await asyncio.to_thread(tacciones.listar_sesiones_viejas, q),
            headers={"Cache-Control": "no-store"},
        )

    @router.post("/sesiones/viejas/retomar")
    async def sesiones_viejas_retomar(request: Request):
        try:
            body = tacc.RetomarViejaBody.model_validate(await request.json())
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail="cuerpo inválido") from exc
        try:
            return JSONResponse(
                await tacciones.retomar_sesion_vieja(tctx(request), body),
                headers={"Cache-Control": "no-store"},
            )
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/sessions/{session_id}/bifurcar")
    async def session_bifurcar(session_id: str, request: Request):
        try:
            body = tacc.BifurcarBody.model_validate(await request.json())
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail="cuerpo inválido") from exc
        try:
            return JSONResponse(
                await tacciones.bifurcar_sesion(tctx(request), session_id, body),
                headers={"Cache-Control": "no-store"},
            )
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/ctrl-c")
    async def terminales_ctrl_c(request: Request):
        if not escritura():
            tacciones.rechazo(tctx(request), "ctrl_c")
            raise HTTPException(status_code=403, detail="escritura apagada")
        body = await tbody(request, tacc.AccionBody)
        try:
            return await tacciones.ctrl_c(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/cerrar")
    async def terminales_cerrar(request: Request):
        body = await tbody(request, tacc.AccionBody)
        try:
            return await tacciones.cerrar(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/renombrar")
    async def terminales_renombrar(request: Request):
        body = await tbody(request, tacc.RenombrarBody)
        try:
            return await tacciones.renombrar(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/repetir/preparar")
    async def terminales_repetir_preparar(request: Request):
        if not escritura():
            tacciones.rechazo(tctx(request), "repetir_preparar")
            raise HTTPException(status_code=403, detail="escritura apagada")
        body = await tbody(request, tacc.AccionBody)
        try:
            return await tacciones.repetir_preparar(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/repetir/confirmar")
    async def terminales_repetir_confirmar(request: Request):
        if not escritura():
            tacciones.rechazo(tctx(request), "repetir_confirmar")
            raise HTTPException(status_code=403, detail="escritura apagada")
        body = await tbody(request, tacc.ConfirmarBody)
        try:
            return await tacciones.repetir_confirmar(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/ventana")
    async def terminales_ventana(request: Request):
        if not escritura():
            tacciones.rechazo(tctx(request), "ventana_abierta")
            raise HTTPException(status_code=403, detail="escritura apagada")
        try:
            body = tacc.VentanaBody.model_validate(await request.json())
        except (ValidationError, ValueError):
            raise HTTPException(status_code=422, detail="cuerpo inválido")
        try:
            return JSONResponse(await tacciones.abrir_ventana(tctx(request), body), headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/ventana/cerrar")
    async def terminales_ventana_cerrar(request: Request):
        return tacciones.cerrar_ventana(tctx(request))

    @router.post("/terminales/comando")
    async def terminales_comando(request: Request):
        if not escritura():
            tacciones.rechazo(tctx(request), "comando")
            raise HTTPException(status_code=403, detail="escritura apagada")
        body = await tbody(request, tacc.ComandoBody)
        try:
            return await tacciones.comando(tctx(request), body)
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/terminales/sesion-comando")
    async def terminales_sesion_comando(request: Request):
        """El `!comando` que Ando escribe en la caja del chat de una sesión de Claude."""
        if not escritura():
            tacciones.rechazo(tctx(request), "comando_libre")
            raise HTTPException(status_code=403, detail="escritura apagada")
        body = await tbody(request, ComandoLibreBody)
        try:
            return JSONResponse(await comando_sesion.correr_libre(body, tctx(request)),
                                headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.post("/sessions/{session_id}/comando")
    async def session_comando(session_id: str, request: Request):
        if not SESSION_ID.match(session_id):
            raise HTTPException(status_code=400, detail="session_id inválido")
        body = await tbody(request, ComandoSesionBody)
        try:
            return JSONResponse(await comando_sesion.correr(session_id, body, tctx(request)),
                                headers={"Cache-Control": "no-store"})
        except TraspasoError as exc:
            return tfail(exc)

    @router.get("/sessions/{session_id}/comando")
    async def session_comando_get(session_id: str):
        return JSONResponse({"detail": "método no permitido"}, status_code=405, headers={"Allow": "POST"})

    for _path in ("/terminales/ventana", "/terminales/ventana/cerrar", "/terminales/comando", "/terminales/sesion-comando",
                  "/terminales/ctrl-c", "/terminales/repetir/preparar", "/terminales/repetir/confirmar",
                  "/terminales/preview", "/terminales/nueva", "/terminales/renombrar", "/terminales/nueva-tarea", "/terminales/nueva-tarea/confiar", "/terminales/nueva-tarea/borrar-copia"):
        router.add_api_route(_path, lambda: JSONResponse({"detail": "método no permitido"}, status_code=405,
                                                     headers={"Allow": "POST"}), methods=["GET"])

    return router
