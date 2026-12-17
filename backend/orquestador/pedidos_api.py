import json
import logging

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, ValidationError

from . import terminales_acciones as tacc
from .avisos import PEDIDO_RE as AVISO_PEDIDO_RE
from .cierre import CierreBody, CierreService, PreviewBody
from .despertadores import DespertadorError
from .dominio import PREFIJO_PEDIDO, TraspasoError
from .guardado import Lote
from .mensaje import MAX_TEXT, MensajeBody
from .nueva_terminal import es_repo_colmena
from .pedido_cierre import motivo_fin_lote, vista_cierre
from .terminales_api import tctx, tfail

log = logging.getLogger(__name__)


class AbrirPedidoBody(BaseModel):
    huella: str = Field("", max_length=128)
    forzar: bool = False


def build_router(*, cierres, despertadores, guardado, mensajes, pedidos_pestana, pegar_mensajes_nuevos, push, tacciones, tnotify,
                 origenes_pedidos=None, resueltos=None) -> APIRouter:
    router = APIRouter()

    def _registrar_hija(item: dict, pane_id: str, nombre: str, ruta: str, rama: str) -> None:
        """Las sesiones abiertas a pedido de otra le avisan cuando terminan o se traban; las pedidas por Colmena, no.
        Una hermana cuelga de la madre de quien la pidió, resuelta al crear el pedido (y de nadie si no tenía)."""
        if origenes_pedidos is None or not pane_id:
            return
        origen, pedida_por = item.get("origen") or {}, None
        if item.get("relacion") == "hermana":
            pedida_por = {"pane_id": origen.get("pane_id"), "nombre": origen.get("nombre")}
            origen = item.get("origen_hermana") or {}
        origenes_pedidos.registrar(pane_id, origen, nombre, ruta, rama, pedida_por)

    @router.get("/pedidos-pestana")
    async def pedidos_pestana_listar():
        return JSONResponse(pedidos_pestana.listar_pendientes(), headers={"Cache-Control": "no-store"})

    @router.get("/pedidos-pestana/resueltos")
    async def pedidos_pestana_resueltos():
        return JSONResponse(resueltos.listar() if resueltos is not None else [], headers={"Cache-Control": "no-store"})

    @router.post("/pedidos-pestana/resueltos/{pedido_id}/descartar", status_code=204)
    async def pedidos_pestana_descartar_resuelto(pedido_id: str):
        if resueltos is None or not resueltos.descartar(pedido_id):
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        return Response(status_code=204)

    async def _aprobar_cierre_de_terminal(pedido_id: str, item: dict, request: Request):
        """Ando aprobó el pedido de cerrar una terminal: misma acción que el botón Cerrar del tablero.

        Se compara contra lo que vio el pedido al crearse (terminal, carpeta, lugar y proceso). Si ya es otra
        terminal, o el intento tocó la terminal y falló, el pedido se descarta; si solo se movió, sigue pendiente."""
        term = item.get("terminal") or {}
        pane_id = term.get("pane_id") or ""
        op_id = f"cerrar-{pedido_id}"
        esperado = {k: term.get(k) or "" for k in ("terminal_id", "cwd", "workspace_id", "tab_id", "proceso")
                    if k in term}
        try:
            previa = await tacciones.preview(tacc.PreviewBody(pane_id=pane_id))
            await tacciones.cerrar(
                tctx(request),
                tacc.AccionBody(id=op_id, pane_id=pane_id, huella=previa["huella"]),
                origen="pedido-pestana",
                esperado=esperado,
            )
        except TraspasoError as exc:
            if exc.status == 404 or exc.extra.get("otra_terminal"):
                # La terminal ya no existe o es otra: el pedido no puede cumplirse, no queda pendiente.
                pedidos_pestana.marcar(pedido_id, "rechazado")
            elif tacciones.id_gastado(op_id):
                # Se tocó la terminal y falló: con el mismo id el reintento diría "ya se hizo" hasta vencer.
                pedidos_pestana.marcar(pedido_id, "rechazado")
                return JSONResponse({"detail": "no pude cerrar la terminal: descarté el pedido"},
                                    status_code=exc.status)
            return tfail(exc)
        except Exception:
            log.exception("pedido-pestana: falló al cerrar %s", pane_id)
            if tacciones.id_gastado(op_id):
                pedidos_pestana.marcar(pedido_id, "rechazado")
                return JSONResponse({"detail": "no pude cerrar la terminal: descarté el pedido"}, status_code=500)
            return JSONResponse({"detail": "falló al cerrar la terminal"}, status_code=500)
        pedidos_pestana.marcar(pedido_id, "abierto")
        push.avisos.marcar_donde(pedido=pedido_id)
        return {"ok": True, "pane_id": pane_id, "cerrada": True}

    async def _aprobar_trabajador_cursor(pedido_id: str, item: dict, request: Request):
        runner = request.app.state.cursor_runner
        origen = {"tipo": "claude", **{k: v for k, v in item["origen"].items() if isinstance(v, str) and v}}
        # Antes del await: un doble toque, el celu y la PC a la vez o un "No" en el medio ven 409.
        if not pedidos_pestana.tomar_para_lanzar(pedido_id):
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        final = "pendiente"
        try:
            datos = item.get("cursor") or {}
            trabajador = await runner.lanzar(carpeta=item["carpeta"], pedido=item["mensaje"], nombre=item["nombre"],
                                             origen=origen, base="head", modelo=datos.get("modelo") or "",
                                             ia=datos.get("ia") or "cursor")
            final = "abierto"
        except TraspasoError as exc:
            if exc.status in (400, 503):
                # Reintentar no lo arregla: sin cursor-agent o con una carpeta que no sirve.
                final = "rechazado"
            return tfail(exc)
        finally:
            pedidos_pestana.soltar_lanzamiento(pedido_id, final)
            if final != "pendiente":
                push.avisos.marcar_donde(pedido=pedido_id)
        return JSONResponse({"ok": True, "trabajador": trabajador}, headers={"Cache-Control": "no-store"})

    def _pedido_en_repo_colmena(item: dict) -> bool:

        carpetas = [item.get("carpeta") or ""] + [p.get("carpeta") or "" for p in item.get("pestanas") or []]
        return any(c and es_repo_colmena(c) for c in carpetas)

    CONFIRMAR_COLMENA = "confirmar_colmena"

    def _colmena_se_permite(item: dict) -> bool:
        """En el repo de Colmena solo van pestañas, tarjetas y tareas sin ticket (con confirmación)."""
        accion = item.get("accion")
        if not accion:
            return True
        return accion == "tarea" and not (item.get("tarea") or {}).get("ticket")

    async def _confirmo_colmena(request: Request) -> bool:
        try:
            cuerpo = json.loads(await request.body() or b"{}")
        except ValueError:
            return False
        return isinstance(cuerpo, dict) and cuerpo.get("confirmo_colmena") is True

    async def _verificar_cierre(item: dict):
        """Preview + protección + estructura de un pedido de cierre. Devuelve (preview, final, motivo, respuesta);
        con `respuesta` el pedido no se puede cerrar: `final` dice cómo queda y `motivo` qué avisar al origen."""
        cierre = item["cierre"]
        try:
            preview = await cierres.preview(PreviewBody(tipo=cierre["tipo"], target_id=cierre["target_id"]))
        except TraspasoError as exc:
            if exc.status in (400, 403):
                return None, "rechazado", "cierre_protegido", tfail(exc)
            if exc.status == 404:
                return None, "rechazado", "cierre_cambio", tfail(exc)
            return None, "pendiente", None, tfail(exc)
        except Exception:
            log.exception("pedido-pestana: falló el preview del cierre")
            return None, "rechazado", "cierre_no_hecho", JSONResponse(
                {"detail": "falló al revisar lo que había que cerrar"}, status_code=500)
        if preview.get("protegido"):
            return None, "rechazado", "cierre_protegido", JSONResponse(
                {"detail": "Eso no se puede cerrar: descarté el pedido"}, status_code=409)
        if CierreService.estructura(preview) != cierre.get("estructura"):
            return None, "rechazado", "cierre_cambio", JSONResponse(
                {"detail": "Cambió lo que había que cerrar: descarté el pedido"}, status_code=409)
        return preview, "pendiente", None, None

    @router.post("/pedidos-pestana/{pedido_id}/vista-cierre")
    async def pedidos_pestana_vista_cierre(pedido_id: str):
        item = pedidos_pestana.get(pedido_id) if AVISO_PEDIDO_RE.match(pedido_id or "") else None
        if item is None or item["estado"] != "pendiente" or not item.get("cierre"):
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        preview, final, motivo, respuesta = await _verificar_cierre(item)
        if respuesta is not None:
            if final != "pendiente":
                # Si una aprobación lo tomó mientras tanto, `marcar` no lo cambia y no se avisa dos veces.
                marcado = pedidos_pestana.marcar(pedido_id, final, motivo=motivo)
                if marcado is not None and marcado["estado"] == final:
                    pedidos_pestana.descartar(item.get("origen") or {}, motivo, pid=pedido_id)
                    push.avisos.marcar_donde(pedido=pedido_id)
            return respuesta
        vista = vista_cierre(preview)
        pedidos_pestana.marcar_vista_cierre(pedido_id, vista["huella"])
        if vista["trabajando"]:
            pedidos_pestana.marcar_aviso_cierre(pedido_id, vista["huella"])
        return JSONResponse(vista, headers={"Cache-Control": "no-store"})

    async def _aprobar_cierre_objetivo(pedido_id: str, item: dict, body: AbrirPedidoBody):
        """Ando aprobó cerrar una sesión, pestaña o tarjeta: guarda en Engram antes y respeta el aviso de "trabajando"."""
        cierre = item["cierre"]
        origen = item.get("origen") or {}
        if not pedidos_pestana.tomar_para_lanzar(pedido_id):
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        final = "pendiente"
        try:
            preview, final, motivo, respuesta = await _verificar_cierre(item)
            if respuesta is not None:
                if motivo:
                    pedidos_pestana.descartar(origen, motivo, pid=pedido_id)
                return respuesta
            cuerpo = CierreBody(id=f"pc-{pedido_id.replace('-', '')[:48]}", tipo=cierre["tipo"],
                                target_id=cierre["target_id"], huella=preview["huella"], origen="pedido-pestana",
                                destino=(cierre.get("label") or "")[:200], confirmado_por="usuario")
            if preview.get("bloqueantes"):
                aviso = cierre.get("aviso_huella")
                if not (body.forzar and body.huella and body.huella == aviso == preview["huella"]):
                    return JSONResponse({"detail": "Está trabajando: revisalo", "bloqueantes": preview["bloqueantes"]},
                                        status_code=409)
                await cierres.execute(cuerpo, guardado="saltado", forzar=True)
                final = "abierto"
                return {"ok": True, "pane_id": "", "cerrada": True}
            if not (body.huella and body.huella == cierre.get("vista_huella") == preview["huella"]):
                # Sin la vista, o con otra huella: lo que se aprobó no es lo que hay ahora.
                final = "rechazado"
                pedidos_pestana.descartar(origen, "cierre_cambio", pid=pedido_id)
                return JSONResponse({"detail": "Cambió lo que había que cerrar: descarté el pedido"}, status_code=409)
            avisado = False

            def al_lote(lote) -> None:
                nonlocal avisado
                if avisado:
                    return
                motivo = motivo_fin_lote(lote.public())
                if not motivo:
                    return
                avisado = True
                if lote.vencido:
                    guardado.cancelar(lote.id)
                pedidos_pestana.descartar(origen, motivo, pid=pedido_id)

            out = await guardado.iniciar_uno(cuerpo, listener=al_lote)
            final = "abierto"
            es_lote = isinstance(out, Lote)
            return {"ok": True, "pane_id": "", "cerrada": not es_lote, "guardando": es_lote}
        except TraspasoError as exc:
            if exc.status != 409:
                final = "rechazado"
                pedidos_pestana.descartar(origen, "cierre_protegido" if exc.status in (400, 403)
                                          else "cierre_no_hecho", pid=pedido_id)
            return JSONResponse({"detail": exc.detail, **({"bloqueantes": exc.extra["bloqueantes"]}
                                                          if "bloqueantes" in exc.extra else {})},
                                status_code=exc.status)
        except Exception:
            log.exception("pedido-pestana: falló al cerrar %s", cierre.get("target_id"))
            final = "rechazado"
            pedidos_pestana.descartar(origen, "cierre_no_hecho", pid=pedido_id)
            return JSONResponse({"detail": "falló al cerrar"}, status_code=500)
        finally:
            pedidos_pestana.soltar_lanzamiento(pedido_id, final)
            if final != "pendiente":
                push.avisos.marcar_donde(pedido=pedido_id)

    def _codigo_fallo_mcp(resp: JSONResponse) -> dict:
        try:
            cuerpo = json.loads(resp.body or b"{}")
        except ValueError:
            cuerpo = {}
        if resp.status_code == 429:
            extra = {}
            try:
                extra["retry_after"] = int(resp.headers.get("retry-after") or 0) or None
            except ValueError:
                pass
            return {"codigo": "tope_alcanzado", **{k: v for k, v in extra.items() if v}}
        if isinstance(cuerpo, dict) and cuerpo.get("codigo") == "requiere_confianza":
            return {"codigo": "requiere_confianza"}
        return {"codigo": "error_al_ejecutar"}

    def _espera_cerrar_igual(resp: JSONResponse) -> bool:
        """409 "Está trabajando": el pedido sigue pendiente para que Ando lo fuerce; no es una falla."""
        if resp.status_code != 409:
            return False
        try:
            cuerpo = json.loads(resp.body or b"{}")
        except ValueError:
            return False
        return isinstance(cuerpo, dict) and "bloqueantes" in cuerpo

    def _espera_confirmar_colmena(resp: JSONResponse) -> bool:
        """400 sin `confirmo_colmena`: el pedido sigue pendiente hasta que Ando lo confirme en la tarjeta."""
        if resp.status_code != 400:
            return False
        try:
            cuerpo = json.loads(resp.body or b"{}")
        except ValueError:
            return False
        return isinstance(cuerpo, dict) and cuerpo.get("codigo") == CONFIRMAR_COLMENA

    @router.post("/pedidos-pestana/{pedido_id}/abrir")
    async def pedidos_pestana_abrir(pedido_id: str, request: Request):
        resp = await _pedidos_pestana_abrir(pedido_id, request)
        item = pedidos_pestana.get(pedido_id) if AVISO_PEDIDO_RE.match(pedido_id or "") else None
        if resueltos is not None and item and isinstance(resp, JSONResponse) and resp.status_code < 400:
            try:
                cuerpo = json.loads(resp.body or b"{}")
                resueltos.completar(pedido_id, pane_id=str((cuerpo.get("pane_ids") or [cuerpo.get("pane_id")])[0] or ""),
                                    pegado=cuerpo.get("pegado") is not False)
            except (ValueError, AttributeError, TypeError):
                pass
        if not item or item.get("via") != "mcp" or not isinstance(resp, JSONResponse):
            return resp
        # Para la sesión que pidió por MCP: el resultado (o por qué falló) queda en el pedido.
        if resp.status_code < 400:
            try:
                cuerpo = json.loads(resp.body or b"{}")
            except ValueError:
                cuerpo = {}
            if "resultado" not in item:
                pedidos_pestana.poner_resultado(pedido_id, {k: cuerpo[k] for k in ("pane_id", "pane_ids", "trabajador")
                                                            if k in cuerpo})
        elif item["estado"] in ("pendiente", "lanzando") and not _espera_cerrar_igual(resp) \
                and not _espera_confirmar_colmena(resp):
            fallo = _codigo_fallo_mcp(resp)
            pedidos_pestana.fallar(pedido_id, fallo.pop("codigo"), **fallo)
            push.avisos.marcar_donde(pedido=pedido_id)
        return resp

    async def _aprobar_mensaje(pedido_id: str, item: dict):
        envio = item["envio"]
        if not pedidos_pestana.tomar_para_lanzar(pedido_id):
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        final = "pendiente"
        try:
            await mensajes.execute(MensajeBody(
                id=f"ppx-{pedido_id.replace('-', '')[:52]}", pane_id=envio["pane_id"], texto=envio["texto"][:MAX_TEXT],
                origen="pedido-pestana", destino=envio.get("nombre") or envio["pane_id"]))
            final = "abierto"
        except TraspasoError as exc:
            return tfail(exc)
        finally:
            pedidos_pestana.soltar_lanzamiento(pedido_id, final)
            if final != "pendiente":
                push.avisos.marcar_donde(pedido=pedido_id)
        pedidos_pestana.poner_resultado(pedido_id, {"pane_id": envio["pane_id"]})
        return JSONResponse({"ok": True, "pane_id": envio["pane_id"]}, headers={"Cache-Control": "no-store"})

    async def _aprobar_programada(pedido_id: str, item: dict, request: Request):
        try:
            espera = request.app.state.agendar_programada_unica(item)
        except DespertadorError as exc:
            return tfail(TraspasoError(429 if exc.codigo == "tope" else 422, exc.mensaje))
        pedidos_pestana.marcar(pedido_id, "abierto")
        push.avisos.marcar_donde(pedido=pedido_id)
        prog = item["programada"]
        resultado = {"cuando": prog.get("cuando") or prog.get("cuando_texto") or "",
                     "en_segundos": int(-(-espera // 1))}
        hecho = next((d for d in despertadores.listar() if d.get("ident") == pedido_id), None)
        if hecho is not None:
            resultado["despertador_id"] = hecho["id"]
        pedidos_pestana.poner_resultado(pedido_id, resultado)
        return JSONResponse({"ok": True, **resultado}, headers={"Cache-Control": "no-store"})

    async def _aprobar_mr_sesion(pedido_id: str, item: dict, request: Request):
        """Sesión en la rama de un MR que no tenía ninguna: en su copia si ya existe, o en una copia nueva que sigue
        a origin. El mensaje es el de la novedad del MR que la pidió."""
        datos = item["mr_sesion"]
        idem = f"pms-{pedido_id.replace('-', '')[:52]}"
        try:
            body = tacc.NuevaTareaBody(id=idem, repo=datos["repo"], tarea=item.get("mensaje") or "",
                                       nombre=(item.get("nombre") or "")[:60].strip() or None, rama=datos["rama"],
                                       base="rama_mr")
        except ValidationError:
            raise HTTPException(status_code=400, detail="La rama del MR es demasiado larga para una copia")
        if not pedidos_pestana.tomar_para_lanzar(pedido_id):
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        final = "pendiente"
        try:
            creado = await tacciones.nueva_tarea(tctx(request), body, permiso=None, nota_ajena=True)
            final = "abierto"
        except TraspasoError as exc:
            return tfail(exc)
        finally:
            pedidos_pestana.soltar_lanzamiento(pedido_id, final)
            if final != "pendiente":
                push.avisos.marcar_donde(pedido=pedido_id)
        if not creado.get("repetido"):
            await pegar_mensajes_nuevos(creado, f"ntm-{body.id[:40]}", item.get("nombre") or "MR")
        pedidos_pestana.poner_resultado(pedido_id, {"pane_id": creado["pane_id"]})
        return JSONResponse({"ok": True, "pane_id": creado["pane_id"]}, headers={"Cache-Control": "no-store"})

    async def _aprobar_tarea(pedido_id: str, item: dict, request: Request):
        datos = item["tarea"]
        ticket = datos.get("ticket")
        nota = item.get("mensaje") or ""
        idem = f"ppt-{pedido_id.replace('-', '')[:52]}"
        copia_de = None
        if ticket:
            body = tacc.NuevaTareaBody(id=idem, repo=item["carpeta"], tarea=nota, nombre=ticket, ticket=ticket)
        else:
            # Tarea sin ticket: la rama y la base son las que vio Ando en la tarjeta. La sesión de origen sale del
            # pedido (la conoce Colmena), nunca de una carpeta que haya mandado la sesión.
            mi_rama = datos.get("base") == "mi_rama"
            if mi_rama and datos.get("head"):
                copia_de = {"head": datos["head"], "rama": datos.get("origen_rama") or "",
                            "session_id": (item.get("origen") or {}).get("session_id") or ""}
            body = tacc.NuevaTareaBody(id=idem, repo=item["carpeta"], tarea=nota, nombre=item.get("nombre") or None,
                                       rama=datos.get("rama"), base=datos.get("base") or "defecto",
                                       base_pane=(item["origen"].get("pane_id") if mi_rama else None))
        ticket = ticket or item.get("nombre") or "tarea"
        if not pedidos_pestana.tomar_para_lanzar(pedido_id):
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        final = "pendiente"
        try:
            creado = await tacciones.nueva_tarea(tctx(request), body, permiso=None, nota_ajena=True,
                                                 copia_de=copia_de)
            final = "abierto"
        except TraspasoError as exc:
            return tfail(exc)
        finally:
            pedidos_pestana.soltar_lanzamiento(pedido_id, final)
            if final != "pendiente":
                push.avisos.marcar_donde(pedido=pedido_id)
        if not creado.get("repetido"):
            await pegar_mensajes_nuevos(creado, f"ntm-{body.id[:40]}", ticket)
        pedidos_pestana.poner_resultado(pedido_id, {"pane_id": creado["pane_id"]})
        _registrar_hija(item, creado["pane_id"], item.get("nombre") or ticket, creado.get("ruta") or "",
                        creado.get("rama") or "")
        return JSONResponse({"ok": True, "pane_id": creado["pane_id"]}, headers={"Cache-Control": "no-store"})

    async def _pedidos_pestana_abrir(pedido_id: str, request: Request):
        if not AVISO_PEDIDO_RE.match(pedido_id or ""):
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        item = pedidos_pestana.get(pedido_id)
        if item is None:
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        if item["estado"] == "vencido":
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        if item["estado"] != "pendiente":
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        if item.get("accion") == "cerrar" and item.get("cierre"):
            try:
                crudo = await request.body()
                body = AbrirPedidoBody.model_validate_json(crudo) if crudo.strip() else AbrirPedidoBody()
            except ValidationError:
                raise HTTPException(status_code=400, detail="cuerpo inválido")
            return await _aprobar_cierre_objetivo(pedido_id, item, body)
        if item.get("accion") == "cerrar":
            return await _aprobar_cierre_de_terminal(pedido_id, item, request)
        if item.get("colmena") or _pedido_en_repo_colmena(item):
            if not _colmena_se_permite(item):
                pedidos_pestana.marcar(pedido_id, "rechazado")
                push.avisos.marcar_donde(pedido=pedido_id)
                return JSONResponse({"detail": "Colmena no abre pedidos en su propio repo"}, status_code=400)
            if not await _confirmo_colmena(request):
                # Sigue pendiente: solo la tarjeta en rojo («Abrir igual») lo aprueba.
                return JSONResponse({"detail": "Este pedido toca el repo de Colmena: confirmalo desde la tarjeta "
                                               "del pedido.", "codigo": CONFIRMAR_COLMENA}, status_code=400)
        if item.get("accion") == "cursor":
            return await _aprobar_trabajador_cursor(pedido_id, item, request)
        if item.get("accion") == "mensaje":
            return await _aprobar_mensaje(pedido_id, item)
        if item.get("accion") == "programada":
            return await _aprobar_programada(pedido_id, item, request)
        if item.get("accion") == "tarea":
            return await _aprobar_tarea(pedido_id, item, request)
        if item.get("accion") == "mr_sesion":
            return await _aprobar_mr_sesion(pedido_id, item, request)
        grupo = await tacciones.grupo_de_sesion(item["origen"].get("pane_id") or "")
        idem = pedidos_pestana.idempotencia_nueva(pedido_id)
        marcado = False

        def marcar_abierto() -> None:
            # Se llama apenas existen las pestañas (antes de esperar a Claude) y, de respaldo, al terminar.
            nonlocal marcado
            if marcado:
                return
            marcado = True
            pedidos_pestana.marcar(pedido_id, "abierto")
            push.avisos.marcar_donde(pedido=pedido_id)

        try:
            try:
                creado = await tacciones.abrir_desde_pedido_pestana(
                    tctx(request),
                    item,
                    idempotencia=idem,
                    grupo=grupo,
                    al_crear=marcar_abierto,
                    permiso=None,
                )
            except TraspasoError as exc:
                if not grupo or exc.status != 409:
                    raise
                creado = await tacciones.abrir_desde_pedido_pestana(
                    tctx(request),
                    item,
                    idempotencia=idem,
                    grupo=None,
                    al_crear=marcar_abierto,
                    permiso=None,
                )
        except TraspasoError as exc:
            return tfail(exc)
        sin_pegar: list[dict] = []
        for fila in creado.get("detalle") or []:
            if fila.get("tipo") != "claude":
                continue
            if not fila.get("pegado"):
                sin_pegar.append(fila)
                continue
            texto = fila.get("mensaje")
            if not texto:
                continue
            msg_id = f"ppm-{pedido_id.replace('-', '')[:52]}-{fila['pane_id'].replace(':', '')[:8]}"
            cuerpo = MensajeBody(
                id=msg_id,
                pane_id=fila["pane_id"],
                texto=(PREFIJO_PEDIDO + texto)[:MAX_TEXT],
                origen="pedido-pestana",
                destino=item["origen"].get("nombre") or fila["pane_id"],
            )
            try:
                await mensajes.execute(cuerpo)
            except TraspasoError:
                fila["pegado"] = False
                sin_pegar.append(fila)
        marcar_abierto()
        for fila in creado.get("detalle") or []:
            if fila.get("tipo") == "claude":
                _registrar_hija(item, fila["pane_id"], fila.get("nombre") or item.get("nombre") or "",
                                item.get("carpeta") or "", "")
        if sin_pegar:
            nombres = ", ".join(f"«{f.get('nombre') or f['pane_id']}»" for f in sin_pegar)
            log.warning("pedido-pestana %s: no pude pegar el mensaje en %s",
                        pedido_id, ", ".join(f["pane_id"] for f in sin_pegar))
            try:
                await tnotify("No pude pegar el mensaje",
                              f"En {nombres} el mensaje quedó sin pegar: pegalo a mano.",
                              "terminal-pedido-sin-pegar", sin_pegar[0]["pane_id"])
            except Exception:
                log.warning("pedido-pestana %s: no pude avisar que no pegó", pedido_id, exc_info=True)
        out: dict = {"ok": True, "pane_id": creado["pane_id"]}
        if creado.get("pane_ids"):
            out["pane_ids"] = creado["pane_ids"]
        if sin_pegar:
            out["pegado"] = False
        return JSONResponse(out, headers={"Cache-Control": "no-store"})

    @router.post("/pedidos-pestana/{pedido_id}/rechazar")
    async def pedidos_pestana_rechazar(pedido_id: str):
        if not AVISO_PEDIDO_RE.match(pedido_id or ""):
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        item = pedidos_pestana.get(pedido_id)
        if item is None:
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        if item["estado"] == "vencido":
            raise HTTPException(status_code=404, detail="pedido no encontrado")
        if item["estado"] != "pendiente":
            raise HTTPException(status_code=409, detail="el pedido ya no está pendiente")
        pedidos_pestana.marcar(pedido_id, "rechazado")
        push.avisos.marcar_donde(pedido=pedido_id)
        return JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})

    return router
