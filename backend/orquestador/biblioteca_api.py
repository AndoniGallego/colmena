import asyncio
import json
import logging
import re
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .biblioteca import ITEM_ID
from .digest import SESSION_ID
from .idiomas import idioma_de, traducir_campos

log = logging.getLogger(__name__)

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class QuitarBody(BaseModel):
    ids: list = Field(max_length=500)


def nota_reunion_en_idioma(vista: dict, idioma: str) -> dict:
    """La `nota` del resumen de una reunión (va dentro de `reunion_raw`, un JSON en texto) en el idioma de la pantalla."""
    raw = vista.get("reunion_raw") if isinstance(vista, dict) else None
    if idioma != "en" or not isinstance(raw, str):
        return vista
    try:
        datos = json.loads(raw)
    except ValueError:
        return vista
    if not isinstance(datos, dict) or not isinstance(datos.get("nota"), str):
        return vista
    return {**vista, "reunion_raw": json.dumps(traducir_campos(datos, idioma, campos=("nota",)), ensure_ascii=False)}


def build_router(library) -> APIRouter:
    router = APIRouter()

    def lib_filters(tipo: str, session: str, desde: str, hasta: str, q: str) -> dict:
        if session and not SESSION_ID.match(session):
            raise HTTPException(status_code=400, detail="session inválido")
        if any(d and not DATE_RE.match(d) for d in (desde, hasta)) or len(q) > 100 or len(tipo) > 80:
            raise HTTPException(status_code=422, detail="filtro inválido")
        return {"tipo": tipo, "session": session, "desde": desde, "hasta": hasta, "q": q}

    @router.get("/biblioteca")
    async def biblioteca_list(request: Request, tipo: str = "", session: str = "", desde: str = "", hasta: str = "",
                              q: str = "", cursor: Optional[str] = None, limit: int = 60):
        filters = lib_filters(tipo, session, desde, hasta, q)
        if not cursor:
            await asyncio.to_thread(library.rescan_on_demand)
        res = await asyncio.to_thread(library.listing, cursor, limit, **filters)
        idioma = idioma_de(request)
        if idioma == "en" and isinstance(res, dict) and isinstance(res.get("items"), list):
            res = {**res, "items": [nota_reunion_en_idioma(i, idioma) for i in res["items"]]}
        return res

    @router.post("/biblioteca/quitar")
    async def biblioteca_quitar(body: QuitarBody):
        if not body.ids or any(not isinstance(i, str) or not ITEM_ID.match(i) for i in body.ids):
            raise HTTPException(status_code=422, detail="ids inválidos")
        quitados = await asyncio.to_thread(library.quitar, body.ids)
        return {"quitados": quitados}

    @router.get("/biblioteca/sesiones")
    async def biblioteca_sessions():
        return await asyncio.to_thread(library.session_list)

    @router.get("/biblioteca/{ident}")
    async def biblioteca_item(request: Request, ident: str, tipo: str = "", session: str = "", desde: str = "",
                              hasta: str = "", q: str = ""):
        filters = lib_filters(tipo, session, desde, hasta, q)
        found = await asyncio.to_thread(library.detail, ident, **filters)
        if found is None:
            raise HTTPException(status_code=404, detail="no encontrado")
        return nota_reunion_en_idioma(found, idioma_de(request))

    @router.get("/biblioteca/{ident}/texto")
    async def biblioteca_text(ident: str):
        text = await asyncio.to_thread(library.text_of, ident)
        if text is None:
            raise HTTPException(status_code=404, detail="no encontrado")
        return {"text": text}

    @router.get("/biblioteca/{ident}/charla")
    async def biblioteca_charla(ident: str):
        charla = await asyncio.to_thread(library.charla_de, ident)
        if charla is None:
            raise HTTPException(status_code=404, detail="no encontrado")
        return JSONResponse({"charla": charla}, headers={"Cache-Control": "no-store"})

    return router
