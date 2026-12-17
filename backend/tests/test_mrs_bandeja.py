"""La bandeja: qué necesita cada MR, descartes por evento, abrir sesión y listado sin detalle."""
import copy
import time

from orquestador import mrs_auto
from orquestador.mrs import Gitlab, MrsService

from test_mrs import (FakeGit, FakeGlab, MATI, _ajustes_mrs, claude, enchufe, glab, mclient, mr, repo, run,  # noqa: F401
                      svc)

DISC = "projects/7/merge_requests/1/discussions"


def _necesita(svc, ref="7:1"):
    run(svc.refresh())
    run(svc.refresh())
    item = next(i for i in run(svc.listado())["items"] if i["ref"] == ref)
    return item["necesita"]


def _de(data, ref="7:1"):
    return next(i for i in data["items"] if i["ref"] == ref)["necesita"]


def _tipos(necesita):
    return [n["tipo"] for n in necesita]


def test_necesita_pipeline_fallido(svc, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    assert _necesita(svc) == [{"clave": "pipeline:501", "tipo": "pipeline", "texto": "Falló el pipeline"}]


def test_sin_novedades_no_necesita_nada(svc, glab):
    assert _necesita(svc) == []


def test_necesita_conflicto_y_comentarios(svc, glab):
    run(svc.refresh())
    m = mr(7, 1, notes=2)
    m["has_conflicts"] = True
    glab.mine[0] = m
    glab.discussions[DISC] = [{"id": "ab12cd34", "notes": [
        {"id": 70, "body": "ojo", "author": MATI, "resolvable": True, "resolved": False},
        {"id": 71, "body": "y esto", "author": MATI, "resolvable": True, "resolved": False}]}]
    run(svc.refresh())
    n = _de(run(svc.listado()))
    assert _tipos(n) == ["conflicto", "comentario"]
    assert n[0] == {"clave": "conflicto:" + "a" * 40, "tipo": "conflicto", "texto": "Tiene conflictos con main"}
    assert n[1]["texto"] == "2 comentarios nuevos" and n[1]["clave"].startswith("comentario:")


def test_necesita_un_comentario_singular(svc, glab):
    run(svc.refresh())
    glab.mine[0] = mr(7, 1, notes=1)
    glab.discussions[DISC] = [{"id": "ab12cd34", "notes": [{"id": 70, "body": "ojo", "author": MATI, "resolvable": True, "resolved": False}]}]
    run(svc.refresh())
    assert _de(run(svc.listado()))[0]["texto"] == "1 comentario nuevo"


def test_necesita_review_solo_revisor_sin_aprobar(svc, glab):
    n = _necesita(svc, "8:2")
    assert n == [{"clave": "review:" + "a" * 40, "tipo": "review", "texto": "Lucía Pérez te pidió revisión"}]
    glab.approvals["projects/8/merge_requests/2/approvals"] = {"approved_by": [], "approvals_required": 1,
                                                               "approvals_left": 1, "user_has_approved": True}
    assert _necesita(svc, "8:2") == []
    glab.approvals.clear()
    glab.review[0]["draft"] = True
    assert _necesita(svc, "8:2") == []


def test_necesita_tope(svc, glab):
    run(svc.refresh())
    ahora = int(time.time())
    svc.estado["auto_envios"]["7:1|pipeline"] = [ahora - 30, ahora - 20, ahora - 10]
    n = _de(run(svc.listado()))
    assert n == [{"clave": f"tope:pipeline:{ahora - 10}", "tipo": "tope",
                  "texto": "Ya le mandé 3 veces lo mismo a la sesión"}]
    svc.estado["auto_envios"]["7:1|pipeline"] = [ahora - mrs_auto.VENTANA_TOPE - 5, ahora - 20, ahora - 10]
    assert _de(run(svc.listado())) == []


def test_descartar_saca_la_necesidad(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    mclient.post("/api/mrs/refrescar")
    vers = mclient.get("/api/mrs").json()["version"]
    r = mclient.post("/api/mrs/7/1/descartar", json={"clave": "pipeline:501"})
    assert r.status_code == 200 and r.json() == {"ok": True}
    data = mclient.get("/api/mrs").json()
    assert data["version"] > vers
    assert _de(data) == []


def test_descarte_no_tapa_evento_nuevo(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    mclient.post("/api/mrs/refrescar")
    mclient.post("/api/mrs/7/1/descartar", json={"clave": "pipeline:501"})
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=502)
    data = mclient.post("/api/mrs/refrescar").json()
    assert [n["clave"] for n in _de(data)] == ["pipeline:502"]


def test_descartar_clave_ajena_400(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    mclient.post("/api/mrs/refrescar")
    assert mclient.post("/api/mrs/7/1/descartar", json={"clave": "pipeline:999"}).status_code == 400
    assert mclient.post("/api/mrs/7/9/descartar", json={"clave": "pipeline:501"}).status_code == 404
    assert mclient.post("/api/mrs/7/1/descartar", json={"clave": ""}).status_code == 422


def test_descartes_se_acotan_y_se_limpian(svc, glab, tmp_path):
    run(svc.refresh())
    svc.estado["descartes"]["7:1"] = [f"pipeline:{n}" for n in range(30)]
    svc.estado["descartes"]["9:9"] = ["pipeline:1"]
    svc._save()
    otro = MrsService(tmp_path, gitlab=Gitlab(runner=glab), local=svc.local, ajustes=_ajustes_mrs())
    assert len(otro.estado["descartes"]["7:1"]) == 20
    run(svc.refresh())
    assert "9:9" not in svc.estado["descartes"]


def test_descartes_sobreviven_al_reinicio(svc, glab, tmp_path):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    run(svc.refresh())
    run(svc.descartar(7, 1, "pipeline:501"))
    otro = MrsService(tmp_path, gitlab=Gitlab(runner=glab), local=svc.local, ajustes=_ajustes_mrs())
    assert otro.estado["descartes"] == {"7:1": ["pipeline:501"]}


def test_abrir_sesion_crea_pedido(mclient, glab):
    llamadas = []

    async def pedir(ref, mensaje):
        llamadas.append((ref, mensaje))
        return "pedido-1"

    mclient.app.state.pedir_sesion_mr = pedir
    mclient.post("/api/mrs/refrescar")
    r = mclient.post("/api/mrs/7/1/abrir-sesion")
    assert r.status_code == 200 and r.json() == {"pedido": "pedido-1"}
    assert llamadas == [("7:1", "Colmena: seguí con el MR !1: revisá su estado en GitLab (pipeline, comentarios, "
                                "conflictos) y contame qué hace falta. Avisame antes del push.")]
    assert mclient.post("/api/mrs/7/9/abrir-sesion").status_code == 404


def test_abrir_sesion_sin_copia_409(mclient, glab):
    async def pedir(ref, mensaje):
        return None

    mclient.app.state.pedir_sesion_mr = pedir
    mclient.post("/api/mrs/refrescar")
    r = mclient.post("/api/mrs/7/1/abrir-sesion")
    assert r.status_code == 409 and r.json()["detail"] == "No hay copia local de este repo"


def test_listado_reusa_sesiones(svc, glab):
    run(svc.refresh())
    n = []
    original = svc.sesiones

    async def contada():
        n.append(1)
        return await original()

    svc.sesiones = contada
    run(svc.listado())
    run(svc.listado())
    assert len(n) == 1
    run(svc.refresh())
    run(svc.listado())
    assert len(n) == 2


def test_listado_vuelve_a_calcular_sesiones_pasado_el_ttl(svc, glab):
    run(svc.refresh())
    reloj = [1000.0]
    svc.clock = lambda: reloj[0]
    n = []
    original = svc.sesiones

    async def contada():
        n.append(1)
        return await original()

    svc.sesiones = contada
    run(svc.listado())
    reloj[0] += 5
    run(svc.listado())
    assert len(n) == 1
    reloj[0] += 6
    run(svc.listado())
    assert len(n) == 2


def test_detalle_ya_no_existe(mclient, glab):
    mclient.get("/api/mrs")
    assert mclient.get("/api/mrs/7/1").status_code in (404, 405)
    assert not hasattr(MrsService, "detalle")


def test_comentario_resuelto_en_gitlab_no_necesita_nada(svc, glab):
    run(svc.refresh())
    glab.mine[0] = mr(7, 1, notes=1)
    glab.discussions[DISC] = [{"id": "ab12cd34", "notes": [
        {"id": 70, "body": "ojo", "author": MATI, "resolvable": True, "resolved": True}]}]
    run(svc.refresh())
    assert _de(run(svc.listado())) == []


def test_reintentar_reabre_el_pipeline_descartado(svc, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    run(svc.refresh())
    run(svc.descartar(7, 1, "pipeline:501"))
    assert _necesita(svc) == []
    run(svc.reintentar(7, 1, pipeline_id=501))
    assert _tipos(_necesita(svc)) == ["pipeline"]


def test_descartar_comentario_adelanta_visto_al_id_de_la_clave(svc, glab):
    run(svc.refresh())
    glab.mine[0] = mr(7, 1, notes=2)
    glab.discussions[DISC] = [{"id": "ab12cd34", "notes": [
        {"id": 70, "body": "ojo", "author": MATI, "resolvable": True, "resolved": False}]}]
    run(svc.refresh())
    clave = _de(run(svc.listado()))[0]["clave"]
    assert clave == "comentario:70"
    # llega otro comentario al caché después de la firma del listado: no debe taparse
    svc._notas["7:1"][1]["otros"].append({"id": 99, "autor": MATI, "cuerpo": "x"})
    run(svc.descartar(7, 1, clave))
    assert svc.estado["visto"]["7:1"] == 70


def test_vistos_apaga_el_punto_sin_sacar_la_necesidad(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    data = mclient.post("/api/mrs/refrescar").json()
    assert next(i for i in data["items"] if i["ref"] == "7:1")["sin_ver"] == 1
    vers = data["version"]
    r = mclient.post("/api/mrs/vistos", json={"vistos": {"7:1": ["pipeline:501"]}})
    assert r.status_code == 200 and r.json() == {"ok": True}
    data = mclient.get("/api/mrs").json()
    item = next(i for i in data["items"] if i["ref"] == "7:1")
    assert item["sin_ver"] == 0 and [n["clave"] for n in item["necesita"]] == ["pipeline:501"]
    assert data["version"] > vers


def test_vistos_no_tapa_una_novedad_posterior(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    mclient.post("/api/mrs/refrescar")
    mclient.post("/api/mrs/vistos", json={"vistos": {"7:1": ["pipeline:501"]}})
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=502)
    data = mclient.post("/api/mrs/refrescar").json()
    item = next(i for i in data["items"] if i["ref"] == "7:1")
    assert item["sin_ver"] == 1


def test_vistos_sobreviven_al_reinicio(svc, glab, tmp_path):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    run(svc.refresh())
    svc.marcar_vistos({"7:1": ["pipeline:501"]})
    otro = MrsService(tmp_path, gitlab=Gitlab(runner=glab), local=svc.local, ajustes=_ajustes_mrs())
    assert otro.estado["vistos"]["7:1"] == ["pipeline:501"]


def test_vistos_marca_solo_las_claves_mandadas(mclient, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    mclient.post("/api/mrs/refrescar")
    mclient.post("/api/mrs/vistos", json={"vistos": {"7:1": ["pipeline:999"]}})
    data = mclient.get("/api/mrs").json()
    assert _item(data, "7:1")["sin_ver"] == 1
    assert _item(data, "8:2")["sin_ver"] == 1


def test_vistos_veinte_claves_nuevas_no_reviven_una_vista(svc, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    run(svc.refresh())
    svc.marcar_vistos({"7:1": ["pipeline:501"]})
    svc.estado["vistos"]["7:1"] += [f"x:{n}" for n in range(25)]
    svc.marcar_vistos({"7:1": ["pipeline:501"]})
    assert "pipeline:501" in svc.estado["vistos"]["7:1"]
    assert all(not c.startswith("x:") for c in svc.estado["vistos"]["7:1"])


def test_vistos_clave_repetida_cuenta_una_vez(svc, glab):
    glab.mine[0] = mr(7, 1, pipe_status="failed", pipe_id=501)
    run(svc.refresh())
    assert svc.marcar_vistos({"7:1": ["pipeline:501", "pipeline:501"]}) == 1
    assert svc.estado["vistos"]["7:1"] == ["pipeline:501"]


def _item(data, ref):
    return next(i for i in data["items"] if i["ref"] == ref)
