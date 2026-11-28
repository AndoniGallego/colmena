import logging
import asyncio
import gzip
import hashlib
import html as htmllib
import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from starlette.applications import Starlette
from starlette.responses import PlainTextResponse, Response, StreamingResponse
from starlette.routing import Route

from . import auth
from .biblioteca import ITEM_ID, SERVED_KINDS, Library, Served, token_valid
from .office_pdf import MSG_FAIL, OfficeConverter, OfficeError

log = logging.getLogger(__name__)

CHUNK = 256 * 1024
RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=(), payment=(), clipboard-read=(), "
                          "display-capture=()",
    "Cache-Control": "private, max-age=300",
}


def html_csp(app_origin: str, cdns: list) -> str:
    c = " ".join(cdns)
    ancestors = app_origin or "'self'"
    return ("sandbox allow-scripts; default-src 'none'; "
            f"script-src 'unsafe-inline' {c}; "
            f"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com {c}; "
            f"font-src 'self' data: https://fonts.gstatic.com {c}; "
            f"img-src 'self' data: blob: {c}; media-src 'self' data: blob:; connect-src 'self' {c}; "
            "worker-src blob:; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; "
            f"frame-ancestors {ancestors}")


def quiet_csp(app_origin: str) -> str:
    return ("sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; "
            f"frame-ancestors {app_origin or chr(39) + 'self' + chr(39)}")


def markdown_csp(app_origin: str) -> str:
    """Visor de markdown: solo scripts del propio visor, sin CDNs ni eval. Mermaid pinta SVG con estilos en línea."""
    ancestors = app_origin or "'self'"
    return ("sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; "
            "img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; "
            f"form-action 'none'; base-uri 'none'; frame-ancestors {ancestors}")


STATIC_DIR = Path(__file__).parent / "estaticos"
BUNDLE_FILES = {"md": "visor-md.js", "mermaid": "visor-mermaid.js"}
BUNDLE_NAME = re.compile(r"^(md|mermaid)-[0-9a-f]{16}\.js$")
BUNDLE_CACHE = "public, max-age=31536000, immutable"


@dataclass
class Bundle:
    name: str
    raw: bytes
    gz: bytes
    stamp: tuple


class Bundles:
    """Los scripts del visor de markdown, con nombre por hash del contenido y gzip hecho una vez.
    Son código de la app (build del repo), sin datos de nadie: por eso se sirven sin token y con caché eterna."""

    def __init__(self, directory: Path):
        self.dir = directory
        self.loaded: dict = {}

    def get(self, which: str) -> Optional[Bundle]:
        f = self.dir / BUNDLE_FILES[which]
        try:
            if f.is_symlink() or not f.is_file():
                return None
            st = f.stat()
            stamp = (st.st_mtime_ns, st.st_size)
            hit = self.loaded.get(which)
            if hit is not None and hit.stamp == stamp:
                return hit
            raw = f.read_bytes()
        except OSError:
            return None
        name = f"{which}-{hashlib.sha256(raw).hexdigest()[:16]}.js"
        bundle = Bundle(name, raw, gzip.compress(raw, 9, mtime=0), stamp)
        self.loaded[which] = bundle
        return bundle

    def by_name(self, name: str) -> Optional[Bundle]:
        m = BUNDLE_NAME.match(name)
        if not m:
            return None
        found = self.get(m.group(1))
        return found if found is not None and found.name == name else None


MD_STYLE = (
    ":root{color-scheme:light dark;--fg:#1c1b22;--bg:#fbfaf7;--mut:#6b6a73;--line:#0000001f;--code:#0000000a}"
    "@media (prefers-color-scheme:dark){:root{--fg:#e9e7f0;--bg:#16151b;--mut:#9a98a6;--line:#ffffff24;--code:#ffffff0d}}"
    "html{-webkit-text-size-adjust:100%}"
    "body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,sans-serif;"
    "padding:20px max(16px,env(safe-area-inset-right)) max(32px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}"
    "main{max-width:760px;margin:0 auto;overflow-wrap:anywhere}"
    "h1,h2,h3{line-height:1.25;text-wrap:balance}a{color:inherit;text-underline-offset:3px}"
    "a:focus-visible{outline:2px solid currentColor;outline-offset:2px}"
    "pre{background:var(--code);border-radius:10px;padding:12px 14px;overflow:auto;font-size:14px;line-height:1.5}"
    "code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}"
    ".md-code{position:relative}.md-code-lang{position:absolute;top:4px;right:10px;font-size:11px;color:var(--mut)}"
    ".md-copy{display:none}"
    ".md-table{overflow-x:auto}table{border-collapse:collapse}th,td{border:1px solid var(--line);padding:6px 10px}"
    "blockquote{margin:0;padding-left:14px;border-left:3px solid var(--line);color:var(--mut)}"
    ".md-mermaid{margin:16px 0;overflow-x:auto}.md-mermaid svg{max-width:100%;height:auto}"
    ".md-mermaid-error::after{content:'No pude dibujar este diagrama';display:block;font-size:13px;color:var(--mut);margin-top:4px}"
    ".aviso{color:var(--mut)}"
)


def embed_json(value) -> str:
    """JSON apto para un <script type=application/json>: sin '<', '>', '&' ni separadores de línea Unicode crudos."""
    out = json.dumps(value, ensure_ascii=False)
    for ch, esc in (("<", "\\u003c"), (">", "\\u003e"), ("&", "\\u0026"), (" ", "\\u2028"), (" ", "\\u2029")):
        out = out.replace(ch, esc)
    return out


def markdown_page(text: str, md: Optional[Bundle], mermaid: Optional[Bundle] = None) -> bytes:
    if md is not None:
        lazy = f' data-mermaid="/_visor/{mermaid.name}"' if mermaid is not None else ""
        body = (f'<main id="md"{lazy}></main>\n<script id="md-data" type="application/json">'
                f'{embed_json({"text": text})}</script>\n<script src="/_visor/{md.name}"></script>')
    else:
        body = '<main><p class="aviso">No pude armar el visor de este archivo.</p></main>'
    return ('<!doctype html><html lang="es"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
            f'<title>Markdown</title><style>{MD_STYLE}</style></head><body>{body}</body></html>').encode()


def pdf_csp() -> str:
    return "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"


class NoCookieMiddleware:
    """La cabecera Cookie se descarta antes de que nadie la lea; el visor solo acepta GET/HEAD."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            scope = {**scope, "headers": [(k, v) for k, v in scope["headers"] if k.lower() != b"cookie"]}
            if scope["method"] not in ("GET", "HEAD"):
                await PlainTextResponse("method not allowed", status_code=405,
                                        headers={"Allow": "GET, HEAD"})(scope, receive, send)
                return

            async def clean(message):
                if message["type"] == "http.response.start":
                    message = {**message, "headers": [(k, v) for k, v in message["headers"]
                                                      if k.lower() != b"set-cookie"]}
                await send(message)

            await self.app(scope, receive, clean)
            return
        await self.app(scope, receive, send)


async def _chunks(fd: int, start: int, end: int):
    try:
        os.lseek(fd, start, os.SEEK_SET)
        left = end - start + 1
        while left > 0:
            data = await asyncio.to_thread(os.read, fd, min(CHUNK, left))
            if not data:
                break
            left -= len(data)
            yield data
    finally:
        os.close(fd)


def create_viewer_app(library: Library, secret: bytes, epoch, cfg, static_dir: Optional[Path] = None,
                      office: Optional[OfficeConverter] = None) -> Starlette:
    converter = office or OfficeConverter(library.dir)
    static = Path(static_dir) if static_dir is not None else STATIC_DIR
    app_origin = cfg.app_origin
    cdns = list(cfg.biblioteca_cdns)

    def not_found() -> Response:
        return PlainTextResponse("not found", status_code=404)

    def respond(request, served: Served, asset: bool) -> Response:
        headers = dict(BASE_HEADERS)
        headers["Cross-Origin-Resource-Policy"] = "cross-origin" if asset else "same-site"
        if asset:
            headers["Access-Control-Allow-Origin"] = "*"
        if served.mime in ("text/html", "image/svg+xml"):
            headers["Content-Security-Policy"] = html_csp(app_origin, cdns)
        elif served.mime == "application/pdf" and not asset:
            headers["Content-Security-Policy"] = pdf_csp()
            headers["Content-Disposition"] = "inline"
        else:
            headers["Content-Security-Policy"] = quiet_csp(app_origin)
        ctype = served.mime + ("; charset=utf-8" if served.mime.startswith("text/") or served.mime ==
                               "image/svg+xml" else "")
        headers["Content-Type"] = ctype
        start, end, status = 0, max(served.size - 1, 0), 200
        if served.kind == "video" or served.mime.startswith("audio/"):
            headers["Accept-Ranges"] = "bytes"
            m = RANGE_RE.match(request.headers.get("range", ""))
            if m and (m.group(1) or m.group(2)):
                if m.group(1):
                    start = int(m.group(1))
                    end = min(int(m.group(2)), served.size - 1) if m.group(2) else served.size - 1
                else:
                    start = max(served.size - int(m.group(2)), 0)
                if start >= served.size or start > end:
                    os.close(served.fd)
                    return Response(status_code=416, headers={**headers, "Content-Range": f"bytes */{served.size}"})
                status = 206
                headers["Content-Range"] = f"bytes {start}-{end}/{served.size}"
        length = 0 if served.size == 0 else end - start + 1
        headers["Content-Length"] = str(length)
        if request.method == "HEAD":
            os.close(served.fd)
            return Response(status_code=status, headers=headers)
        return StreamingResponse(_chunks(served.fd, start, end), status_code=status, headers=headers)

    def read_fd(fd: int, limit: int) -> bytes:
        with os.fdopen(fd, "rb") as fh:
            return fh.read(limit + 1)

    bundles = Bundles(static)

    def load_bundles() -> tuple:
        return bundles.get("md"), bundles.get("mermaid")

    async def markdown(request, item, rel: str) -> Response:
        if rel:
            return not_found()
        md_bundle, mermaid_bundle = await asyncio.to_thread(load_bundles)
        headers = dict(BASE_HEADERS)
        served = await asyncio.to_thread(library.open_main, item)
        if served is None:
            return not_found()
        data = await asyncio.to_thread(read_fd, served.fd, served.size)
        try:
            page = markdown_page(data.decode("utf-8"), md_bundle, mermaid_bundle)
        except UnicodeDecodeError:
            return not_found()
        headers.update({"Cross-Origin-Resource-Policy": "same-site", "Content-Type": "text/html; charset=utf-8",
                        "Content-Security-Policy": markdown_csp(app_origin), "Content-Length": str(len(page))})
        return Response(page if request.method == "GET" else b"", headers=headers)

    async def bundle_route(request):
        which = (BUNDLE_NAME.match(request.path_params["name"]) or [None, None])[1]
        if which is None or not library.count_asset("_visor", str(int(time.time()) // 60 * 60 + 180), which):
            return PlainTextResponse("too many requests", status_code=429) if which else not_found()
        bundle = await asyncio.to_thread(bundles.by_name, request.path_params["name"])
        if bundle is None:
            return not_found()
        headers = dict(BASE_HEADERS)
        headers.update({"Cache-Control": BUNDLE_CACHE, "Cross-Origin-Resource-Policy": "cross-origin",
                        "Access-Control-Allow-Origin": "*", "Content-Type": "text/javascript; charset=utf-8",
                        "Content-Security-Policy": quiet_csp(app_origin), "Vary": "Accept-Encoding"})
        body = bundle.raw
        if "gzip" in request.headers.get("accept-encoding", "").lower():
            body = bundle.gz
            headers["Content-Encoding"] = "gzip"
        headers["Content-Length"] = str(len(body))
        return Response(body if request.method == "GET" else b"", headers=headers)

    def office_error(message: str) -> Response:
        page = ('<!doctype html><html lang="es"><head><meta charset="utf-8">'
                '<meta name="viewport" content="width=device-width,initial-scale=1">'
                f'<title>{htmllib.escape(message)}</title><style>{MD_STYLE}</style></head>'
                f'<body><main><p class="aviso">{htmllib.escape(message)}</p></main></body></html>').encode()
        headers = dict(BASE_HEADERS)
        headers.update({"Cache-Control": "no-store", "Content-Security-Policy": quiet_csp(app_origin),
                        "Cross-Origin-Resource-Policy": "same-site", "Content-Type": "text/html; charset=utf-8"})
        return Response(page, status_code=422, headers=headers)

    async def office_pdf(request, item) -> Response:
        served = await asyncio.to_thread(library.open_main, item)
        if served is None:
            return not_found()
        data = await asyncio.to_thread(read_fd, served.fd, served.size)
        try:
            pdf = await asyncio.to_thread(converter.convert, data, served.ext)
            fd = os.open(pdf, os.O_RDONLY | os.O_NOFOLLOW)
        except OfficeError as exc:
            return office_error(str(exc))
        except Exception:
            log.debug("office_pdf: falló (se sigue)", exc_info=True)
            return office_error(MSG_FAIL)
        return respond(request, Served(fd, os.fstat(fd).st_size, "application/pdf", "pdf", "pdf"), asset=False)

    async def view(request):
        p = request.path_params
        ident, exp, sig = p["item_id"], p["exp"], p["sig"]
        rel = p.get("rest", "")
        if not token_valid(secret, ident, exp, sig, epoch()):
            return not_found()
        item = library.items.get(ident)
        if item is None or not ITEM_ID.match(ident) or item["kind"] not in SERVED_KINDS:
            return not_found()
        if item["kind"] == "markdown":
            return await markdown(request, item, rel)
        if item["kind"] == "office":
            return await office_pdf(request, item) if not rel else not_found()
        if rel:
            if not library.count_asset(ident, exp, sig):
                return PlainTextResponse("too many requests", status_code=429)
            served = await asyncio.to_thread(library.open_asset, item, rel)
        else:
            served = await asyncio.to_thread(library.open_main, item)
        if served is None:
            return not_found()
        return respond(request, served, asset=bool(rel))

    routes = [Route("/_visor/{name}", bundle_route, methods=["GET", "HEAD"]),
              Route("/v/{item_id}/{exp}/{sig}/", view, methods=["GET", "HEAD"]),
              Route("/v/{item_id}/{exp}/{sig}/{rest:path}", view, methods=["GET", "HEAD"])]
    viewer = Starlette(routes=routes)
    viewer.add_middleware(auth.TailscaleUserMiddleware, user=cfg.tailscale_user)
    viewer.add_middleware(auth.CidrMiddleware, networks=auth.parse_networks(cfg.allowed_cidrs))
    viewer.add_middleware(NoCookieMiddleware)
    return viewer
