import json

from orquestador.engram_orden import OrdenMemorias

from test_engram_orden import AHORA, FakeCliente, obs

O = {"Origin": "http://testserver"}


def poner(app, tmp_path, observaciones, cliente=None, claude=None):
    cliente = cliente or FakeCliente()
    orden = OrdenMemorias("proyecto", lambda: cliente, lambda: {"observations": observaciones}, tmp_path / "resp",
                          claude=claude, ahora=lambda: AHORA)
    app.state.orden_memorias.__dict__.update(orden.__dict__)
    return cliente


def test_panorama_y_buscar(authed, app, tmp_path):
    poner(app, tmp_path, [obs(1, pinned=True), obs(2, "session_summary", creada="2026-09-01 00:00:00"), obs(3, titulo="Deploy")])
    p = authed.get("/api/memoria/engram?dias=30").json()
    assert p["total"] == 3 and [f["id"] for f in p["fijadas"]] == [1] and p["resumenes_viejos"] == 1
    assert [r["id"] for r in authed.get("/api/memoria/engram/buscar?q=deploy").json()["items"]] == [3]
    assert authed.get("/api/memoria/engram/buscar?q=d").status_code == 400
    assert authed.get("/api/memoria/engram?dias=1").status_code == 422


def test_acciones_sobre_una_memoria(authed, app, tmp_path):
    cliente = poner(app, tmp_path, [obs(1)])
    assert authed.post("/api/memoria/engram/1/fijar", json={"fijar": True}, headers=O).status_code == 200
    assert authed.post("/api/memoria/engram/1/revisada", headers=O).status_code == 200
    assert authed.post("/api/memoria/engram/1/descartar", headers=O).status_code == 200
    assert [n for n, _ in cliente.llamadas] == ["mem_pin", "mem_review", "mem_delete"]
    assert authed.post("/api/memoria/engram/9/descartar", headers=O).status_code == 404


def test_archivar_resumenes(authed, app, tmp_path):
    cliente = poner(app, tmp_path, [obs(2, "session_summary", creada="2026-09-01 00:00:00")])
    r = authed.post("/api/memoria/engram/archivar", json={"dias": 30}, headers=O).json()
    assert r["archivados"] == 1 and r["respaldo"].startswith("engram-")
    assert cliente.llamadas == [("mem_delete", {"id": 2, "expected_project": "proyecto"})]


def test_parecidas_borrador_y_juntar(authed, app, tmp_path):
    async def claude(prompt):
        if "Agrupá" in prompt:
            return json.dumps({"grupos": [{"tema": "Deploy", "ids": [1, 2]}]})
        return json.dumps({"titulo": "Junta", "contenido": "Texto", "tipo": "decision"})

    def consolidar(args):
        return {"status": "consolidated", "survivor": {"id": 7}} if args.get("confirm") else {"plan": {"fingerprint": "f1"}}

    poner(app, tmp_path, [obs(1), obs(2)], cliente=FakeCliente({"mem_consolidate": consolidar}), claude=claude)
    grupos = authed.post("/api/memoria/engram/parecidas", headers=O).json()["grupos"]
    assert grupos[0]["tema"] == "Deploy"
    b = authed.post("/api/memoria/engram/borrador", json={"ids": [1, 2]}, headers=O).json()
    assert b["fingerprint"] == "f1"
    r = authed.post("/api/memoria/engram/juntar", json={"ids": [1, 2], **b}, headers=O)
    assert r.json() == {"id": 7}
    assert authed.post("/api/memoria/engram/borrador", json={"ids": [1]}, headers=O).status_code == 400


def test_otro_origen_no_escribe(authed, app, tmp_path):
    cliente = poner(app, tmp_path, [obs(1)])
    assert authed.post("/api/memoria/engram/1/descartar", headers={"Origin": "http://malo.example"}).status_code == 403
    assert cliente.llamadas == []


def test_la_nota_del_respaldo_sale_en_ingles(authed, app, tmp_path):
    from orquestador.textos import Textos

    async def claude(prompt):
        return json.dumps({"grupos": [{"tema": "Deploy", "ids": [1, 2]}]})

    async def cli_roto(argv, stdin, cwd, entorno, timeout):
        return 1, b"", b""

    poner(app, tmp_path, [obs(1), obs(2)], claude=claude)
    conf = type("C", (), {"de": staticmethod(lambda trabajo: ("codex", ""))})()
    app.state.orden_memorias.textos = Textos(conf, tmp_path / "t", buscar=lambda i: "/b/" + i, runner=cli_roto)
    r = authed.post("/api/memoria/engram/parecidas?idioma=en", headers=O).json()
    assert r["nota"] == "Claude did it because Codex failed"
    r = authed.post("/api/memoria/engram/parecidas", headers=O).json()
    assert r["nota"] == "Lo hizo Claude porque Codex falló"
