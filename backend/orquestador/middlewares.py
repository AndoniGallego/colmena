"""Middlewares de la app: tope de cuerpo y cabeceras de seguridad, y el orden en que se montan."""
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.middleware.gzip import GZipMiddleware

from . import auth
from . import mostrar as mostrar_mod
from . import uploads as uploads_mod
from . import voz as voz_mod
from .config import Config
from .hardening import HardeningMiddleware, build_csp
from .idiomas import TraducirErroresMiddleware

MAX_BODY = 64 * 1024
PERMISSIONS_POLICY = b"microphone=(self), camera=(), geolocation=(), usb=(), payment=(), display-capture=()"
RUTAS_CAPTURA = frozenset({"/api/reunion/mostrar", "/api/guia/pedir", "/api/guia/siguiente",
                           "/api/navegador/respuesta"})


class SecurityMiddleware:
    def __init__(self, app, csp: str):
        self.app = app
        self.csp = csp.encode()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        length = headers.get(b"content-length", b"0")
        chunked = b"chunked" in headers.get(b"transfer-encoding", b"")
        if scope["method"] == "POST" and scope["path"] == "/api/uploads":
            too_big = not length.isdigit() or int(length) > max(uploads_mod.MAX_UPLOAD, uploads_mod.MAX_VIDEO) + uploads_mod.MAX_BODY_OVERHEAD
        elif scope["method"] == "POST" and scope["path"] in RUTAS_CAPTURA:
            too_big = not length.isdigit() or int(length) > mostrar_mod.CUERPO_MAX or chunked
        elif scope["method"] == "POST" and scope["path"] == "/api/voz/transcribir":
            too_big = not length.isdigit() or int(length) > voz_mod.MAX_AUDIO + voz_mod.MAX_BODY_OVERHEAD
        else:
            too_big = not length.isdigit() or int(length) > MAX_BODY or chunked
        is_api = scope["path"].startswith("/api/")

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                extra = [(b"content-security-policy", self.csp), (b"x-content-type-options", b"nosniff"),
                         (b"referrer-policy", b"no-referrer"), (b"permissions-policy", PERMISSIONS_POLICY)]
                existentes = {k.lower() for k, _ in message["headers"]}
                if is_api and b"cache-control" not in existentes:
                    extra.append((b"cache-control", b"no-store"))
                nuevas = [(k, v) for k, v in extra if k.lower() not in existentes]
                message = {**message, "headers": list(message["headers"]) + nuevas}
            await send(message)

        if too_big:
            await JSONResponse({"detail": "cuerpo demasiado grande"}, status_code=413)(scope, receive,
                                                                                    send_with_headers)
            return
        await self.app(scope, receive, send_with_headers)


def montar_middlewares(app: FastAPI, cfg: Config, entrada_interna: bool) -> None:
    """El orden importa: el último que se agrega es el primero que ve el pedido."""
    # entrada_interna=False: sin Host/CIDR/Tailscale/Hardening aquí; envolver con entrada.pila_para.
    if entrada_interna:
        app.add_middleware(HardeningMiddleware, app_origin=cfg.app_origin)
        app.add_middleware(auth.TailscaleUserMiddleware, user=cfg.tailscale_user, estricto=False)
        app.add_middleware(auth.CidrMiddleware, networks=auth.parse_networks(cfg.allowed_cidrs))
    app.add_middleware(SecurityMiddleware, csp=build_csp(cfg.viewer_origin))
    # Afuera de Security (traduce también su 413) y adentro de GZip (lee el cuerpo sin comprimir).
    app.add_middleware(TraducirErroresMiddleware)
    app.add_middleware(GZipMiddleware, minimum_size=1024)
