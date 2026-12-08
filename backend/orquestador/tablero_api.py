from fastapi import APIRouter, HTTPException

from .atajos import AtajosBody
from .avisos import SESSION_RE
from .board import find_session_agent
from .enchufe import TerminalesError
from .ir_a_pc import IrAPcError
from .orden_tablero import (
    DesplegadasBody,
    OrdenPestanasBody,
    OrdenTableroBody,
    PlegadasBody,
    SilencioBody,
)


def build_router(*, hub, state, emit_all, app_state) -> APIRouter:
    router = APIRouter()

    @router.get("/board")
    async def board():
        try:
            return await hub.current()
        except (TerminalesError, OSError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")

    @router.get("/tablero/orden")
    async def tablero_orden_get():
        return {"orden": state.orden_tablero(), "pestanas": state.orden_pestanas(), "plegadas": state.plegadas(),
                "desplegadas": state.desplegadas(), "silenciadas": state.silenciadas()}

    @router.put("/tablero/orden")
    async def tablero_orden_put(body: OrdenTableroBody):
        orden = body.orden
        state.set_orden_tablero(orden)
        emit_all("orden_tablero", {"orden": orden})
        if not orden:
            had = bool(state.orden_pestanas())
            state.clear_orden_pestanas()
            if had:
                emit_all("orden_pestanas", {"grupo": "", "orden": []})
        return {"ok": True}

    @router.get("/atajos")
    async def atajos_get():
        return {"atajos": state.atajos()}

    @router.put("/atajos")
    async def atajos_put(body: AtajosBody):
        state.set_atajos(body.atajos)
        return {"ok": True}

    @router.put("/tablero/orden-pestanas")
    async def tablero_orden_pestanas_put(body: OrdenPestanasBody):
        grupo = body.grupo
        orden = body.orden
        state.set_orden_pestanas_grupo(grupo, orden)
        emit_all("orden_pestanas", {"grupo": grupo, "orden": orden})
        return {"ok": True}

    @router.put("/tablero/plegadas")
    async def tablero_plegadas_put(body: PlegadasBody):
        plegadas = body.plegadas
        state.set_plegadas(plegadas)
        emit_all("plegadas", {"plegadas": plegadas})
        return {"ok": True}

    @router.put("/tablero/desplegadas")
    async def tablero_desplegadas_put(body: DesplegadasBody):
        desplegadas = body.desplegadas
        state.set_desplegadas(desplegadas)
        emit_all("desplegadas", {"desplegadas": desplegadas})
        return {"ok": True}

    @router.put("/sesiones/{sid}/silencio")
    async def sesion_silencio_put(sid: str, body: SilencioBody):
        if not SESSION_RE.match(sid):
            raise HTTPException(status_code=400, detail="sid inválido")
        state.set_silenciada(sid, body.on)
        emit_all("silenciadas", {"silenciadas": state.silenciadas()})
        return {"ok": True}

    @router.post("/sesiones/{sid}/ir-a-pc")
    async def sesion_ir_a_pc(sid: str):
        if not SESSION_RE.match(sid):
            raise HTTPException(status_code=400, detail="sid inválido")
        try:
            agent = find_session_agent(await hub.current(), sid)
        except (TerminalesError, OSError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=f"Las terminales no responden: {exc}")
        if not agent:
            raise HTTPException(status_code=404, detail="sesión no encontrada")
        try:
            await app_state.ir_a_pc.abrir(sid, agent.get("pane_id"), agent.get("title") or agent.get("doing") or "")
        except IrAPcError as exc:
            raise HTTPException(status_code=exc.status, detail=exc.detail)
        return {"ok": True}

    return router
