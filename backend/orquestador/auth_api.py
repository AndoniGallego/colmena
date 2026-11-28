import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import auth
from .config import bump_epoch, verify_pin

log = logging.getLogger(__name__)


class LoginBody(BaseModel):
    pin: str = Field(max_length=128)


def build_routers(*, cfg, data_directory, epoch, limiter, secret, tacciones) -> tuple[APIRouter, APIRouter]:
    public = APIRouter()
    api = APIRouter()

    @public.post("/login")
    async def login(body: LoginBody, request: Request):
        ip = request.client.host if request.client else "?"
        wait, ok = await limiter.comprobar(ip, lambda: verify_pin(body.pin, cfg.pin))
        if wait:
            return JSONResponse({"detail": "demasiados intentos"}, status_code=429,
                                headers={"Retry-After": str(wait)})
        if not ok:
            log.warning("login fallido desde %s", ip)
            raise HTTPException(status_code=401, detail="PIN incorrecto")
        log.info("login ok desde %s", ip)
        response = JSONResponse({"ok": True})
        response.set_cookie(auth.COOKIE_NAME, auth.sign_session(secret, epoch=epoch[0]), max_age=auth.COOKIE_TTL,
                            httponly=True, samesite="strict", path="/", secure=True)
        return response

    @api.post("/logout")
    async def logout():
        tacciones.ventana.cerrar()
        response = JSONResponse({"ok": True})
        response.delete_cookie(auth.COOKIE_NAME, path="/", secure=True, httponly=True, samesite="strict")
        return response

    @api.post("/sessions/revoke-all")
    async def revoke_all():
        epoch[0] = bump_epoch(data_directory)
        tacciones.ventana.cerrar()
        response = JSONResponse({"ok": True})
        response.delete_cookie(auth.COOKIE_NAME, path="/", secure=True, httponly=True, samesite="strict")
        return response

    @api.get("/me")
    async def me():
        return {"ok": True}

    return public, api
