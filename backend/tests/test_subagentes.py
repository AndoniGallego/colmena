import json
import os
import time

from conftest import SID
from orquestador.digest import DigestService
from orquestador.subagentes import ConteoSubagentes, SubagentService

SECRET = "sk-SECRETO-123"


def tu(name, inp, mid="m1", model="claude-sonnet-5-5", out=10):
    return {"type": "assistant", "timestamp": "2026-10-01T19:00:00.000Z",
            "message": {"id": mid, "model": model, "usage": {"input_tokens": 5, "output_tokens": out},
                        "content": [{"type": "tool_use", "id": "x", "name": name, "input": inp}]}}


def make_agent(projects, aid, lines, desc="Revisar algo", tool_id="toolu_1", old=0):
    folder = projects / "-proj" / SID / "subagents"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"agent-{aid}.meta.json").write_text(json.dumps(
        {"agentType": "general-purpose", "description": desc, "toolUseId": tool_id, "prompt": SECRET}))
    log = folder / f"agent-{aid}.jsonl"
    log.write_text("\n".join(json.dumps(l) for l in lines) + "\n")
    if old:
        t = time.time() - old
        os.utime(log, (t, t))
    return log


def svc(projects):
    d = DigestService(projects)
    return SubagentService(projects, d.find)


def test_working_step_and_no_secrets(tmp_path, projects):
    make_agent(projects, "aaaa1111bbbb", [
        {"type": "user", "timestamp": "2026-10-01T18:59:00.000Z", "message": {"content": SECRET}},
        tu("Read", {"file_path": f"/home/x/{SECRET}/dir/app.py"}, "m1", out=7),
        tu("Bash", {"command": f"curl -H 'Authorization: {SECRET}' x", "description": "Corre los tests"}, "m2", out=3),
    ])
    items = svc(projects).listar(SID)
    assert len(items) == 1
    it = items[0]
    assert it["estado"] == "trabajando" and it["paso"] == "Corriendo: Corre los tests"
    assert it["descripcion"] == "Revisar algo" and it["modelo"] == "sonnet" and it["id"] == "aaaa1111"
    assert it["tokens"] == 20
    assert SECRET not in json.dumps(items)


def test_steps_translation(tmp_path, projects):
    cases = [("Read", {"file_path": "/a/b/c.py"}, "Leyendo c.py"), ("Edit", {"file_path": "/a/z.vue", "new_string": SECRET}, "Editando z.vue"),
             ("Bash", {"command": SECRET}, "Corriendo un comando"), ("Grep", {"pattern": SECRET}, "Buscando en el código"),
             ("WebFetch", {"url": SECRET}, "Buscando en internet"), ("Agent", {"prompt": SECRET}, "Lanzando un agente"),
             ("Foo", {}, "Usando Foo"), ("Bash", {"description": "x" * 200}, "Corriendo: " + "x" * 79 + "…")]
    for n, (name, inp, want) in enumerate(cases):
        make_agent(projects, f"id{n}", [tu(name, inp)], desc=f"d{n}")
    got = {i["descripcion"]: i["paso"] for i in svc(projects).listar(SID)}
    for n, (_, _, want) in enumerate(cases):
        assert got[f"d{n}"] == want
        assert SECRET not in got[f"d{n}"]


def test_finished_by_parent_notification(tmp_path, projects):
    make_agent(projects, "done1", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_done")
    parent = projects / "-proj" / f"{SID}.jsonl"
    parent.write_text(parent.read_text() + json.dumps({"type": "queue-operation", "content":
        "<task-notification>\n<task-id>done1</task-id>\n<tool-use-id>toolu_done</tool-use-id>\n<output-file>/x</output-file>\n<status>completed</status>\n</task-notification>"}) + "\n")
    it = svc(projects).listar(SID)[0]
    assert it["estado"] == "termino" and it["paso"] == "Terminó"


def test_finished_by_handback_and_idle(tmp_path, projects):
    make_agent(projects, "hb", [tu("SubagentHandback", {"message": SECRET})], desc="a")
    make_agent(projects, "idle", [tu("Read", {"file_path": "a.py"})], desc="b", old=3600)
    got = {i["descripcion"]: i for i in svc(projects).listar(SID)}
    assert got["a"]["estado"] == "termino"
    assert got["b"]["estado"] == "sin_actividad" and got["b"]["paso"] == ""
    order = [i["estado"] for i in svc(projects).listar(SID)]
    assert order == ["sin_actividad", "termino"]


def test_tail_only_and_cap(tmp_path, projects):
    big = [tu("Read", {"file_path": "old.py"}, f"m{i}") for i in range(2000)]
    big.append(tu("Edit", {"file_path": "/z/new.py"}, "last"))
    make_agent(projects, "big", big)
    assert svc(projects).listar(SID)[0]["paso"] == "Editando new.py"
    for n in range(40):
        make_agent(projects, f"c{n:02d}", [tu("Read", {"file_path": "a"})], desc=f"c{n}")
    assert len(svc(projects).listar(SID)) == 30


def test_traversal_and_symlinks(tmp_path, projects):
    s = svc(projects)
    assert s.listar("../etc") == [] and s.listar("nada") == []
    outside = tmp_path / "fuera"
    outside.mkdir()
    (outside / "agent-evil.meta.json").write_text(json.dumps({"description": SECRET}))
    (outside / "agent-evil.jsonl").write_text(json.dumps(tu("Read", {"file_path": "a"})) + "\n")
    folder = projects / "-proj" / SID
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "subagents").symlink_to(outside)
    assert s.listar(SID) == []
    (folder / "subagents").unlink()
    real = folder / "subagents"
    real.mkdir()
    (real / "agent-evil.meta.json").symlink_to(outside / "agent-evil.meta.json")
    assert s.listar(SID) == []


def test_endpoint(authed, projects, client):
    make_agent(projects, "ep1", [tu("Glob", {"pattern": "*"})])
    r = authed.get(f"/api/sessions/{SID}/subagentes")
    assert r.status_code == 200 and r.json()["items"][0]["paso"] == "Buscando en el código"
    assert authed.get("/api/sessions/..%2Fx/subagentes").status_code in (400, 404)


def test_endpoint_requires_auth(client, projects):
    assert client.get(f"/api/sessions/{SID}/subagentes").status_code == 401


def test_parent_status_cached_until_parent_changes(tmp_path, projects, monkeypatch):
    from orquestador import subagentes as sa

    parent = projects / "-proj" / f"{SID}.jsonl"
    parent.write_text(json.dumps({"type": "queue-operation", "content":
        "<tool-use-id>toolu_x</tool-use-id><status>completed</status>"}) + "\n")
    s = svc(projects)
    tails = []
    orig_tail = sa._read_range

    def spy_tail(path, a, b):
        tails.append(1)
        return orig_tail(path, a, b)

    monkeypatch.setattr(sa, "_read_range", spy_tail)
    s._parent_status(parent)
    s._parent_status(parent)
    assert len(tails) == 1
    parent.write_text(parent.read_text() + "\n")
    s._parent_status(parent)
    assert len(tails) == 2
    s._parent_status(parent)
    assert len(tails) == 2


def _notificar(projects, tool_id, status="completed", ts=None):
    parent = projects / "-proj" / f"{SID}.jsonl"
    linea = {"type": "queue-operation", "operation": "enqueue", "content":
             f"<task-notification>\n<tool-use-id>{tool_id}</tool-use-id>\n<status>{status}</status>\n</task-notification>"}
    if ts:
        linea["timestamp"] = ts
    parent.write_text(parent.read_text() + json.dumps(linea) + "\n")


def test_reanudado_tras_la_notificacion_sigue_trabajando(tmp_path, projects):
    # Como en la demo: terminó, llegó la notificación y se reanudó con SendMessage con el mismo id.
    make_agent(projects, "res1", [tu("Read", {"file_path": "a.py"}),
                                  {**tu("Edit", {"file_path": "b.py"}, "m2"), "timestamp": "2026-10-01T19:05:00.000Z"}],
               tool_id="toolu_res")
    _notificar(projects, "toolu_res", ts="2026-10-01T19:00:30.000Z")
    it = svc(projects).listar(SID)[0]
    assert it["estado"] == "trabajando" and it["paso"] == "Editando b.py"


def test_notificacion_posterior_al_ultimo_evento_lo_termina(tmp_path, projects):
    make_agent(projects, "fin1", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_fin")
    _notificar(projects, "toolu_fin", ts="2026-10-01T19:01:00.000Z")
    assert svc(projects).listar(SID)[0]["estado"] == "termino"


def test_reanudado_y_vuelto_a_notificar_termina(tmp_path, projects):
    make_agent(projects, "res2", [tu("Read", {"file_path": "a.py"}),
                                  {**tu("Edit", {"file_path": "b.py"}, "m2"), "timestamp": "2026-10-01T19:05:00.000Z"}],
               tool_id="toolu_r2")
    _notificar(projects, "toolu_r2", ts="2026-10-01T19:00:30.000Z")
    _notificar(projects, "toolu_r2", status="killed", ts="2026-10-01T19:06:00.000Z")
    assert svc(projects).listar(SID)[0]["estado"] == "termino"


def test_conteo_cuenta_solo_los_que_trabajan(tmp_path, projects):
    make_agent(projects, "w1", [tu("Read", {"file_path": "a"})], desc="a")
    make_agent(projects, "h1", [tu("SubagentHandback", {"message": "x"})], desc="b")
    c = ConteoSubagentes(svc(projects))
    c.actualizar([SID])
    assert c.trabajando(SID) == 1


def test_conteo_usa_cache_hasta_el_ttl():
    llamadas, t = [], [100.0]

    class Fake:
        def listar(self, sid):
            llamadas.append(sid)
            return [{"estado": "trabajando"}]
    c = ConteoSubagentes(Fake(), ttl=15.0, ahora=lambda: t[0])
    c.actualizar(["s"])
    c.actualizar(["s"])
    assert c.trabajando("s") == 1 and len(llamadas) == 1
    t[0] += 15.1
    c.actualizar(["s"])
    assert len(llamadas) == 2


def test_conteo_si_falla_da_cero():
    class Rota:
        def listar(self, sid):
            raise OSError("x")
    c = ConteoSubagentes(Rota())
    c.actualizar(["s"])
    assert c.trabajando("s") == 0


def test_trabajando_no_lee_disco():
    class Fake:
        def listar(self, sid):
            raise AssertionError("no debe leer disco")
    c = ConteoSubagentes(Fake())
    assert c.trabajando("s") == 0


def test_actualizar_no_corre_en_dos_hilos_a_la_vez():
    import threading
    estado = {"activos": 0, "max": 0}
    guarda = threading.Lock()
    soltar = threading.Event()

    class Fake:
        def listar(self, sid):
            with guarda:
                estado["activos"] += 1
                estado["max"] = max(estado["max"], estado["activos"])
            soltar.wait(0.2)
            with guarda:
                estado["activos"] -= 1
            return []
    c = ConteoSubagentes(Fake(), tope=1)
    hilos = [threading.Thread(target=c.actualizar, args=([f"s{i}"],)) for i in range(4)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    assert estado["max"] == 1


def test_finished_by_task_id_when_resumed(tmp_path, projects):
    """Retomado con SendMessage: la notificación trae otro tool-use-id, pero el task-id es el del agente."""
    make_agent(projects, "af59a945c592908ae", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_orig", old=3600)
    parent = projects / "-proj" / f"{SID}.jsonl"
    parent.write_text(parent.read_text() + json.dumps({"type": "queue-operation", "content":
        "<task-notification>\n<task-id>af59a945c592908ae</task-id>\n<tool-use-id>toolu_sendmsg</tool-use-id>\n"
        "<status>completed</status>\n</task-notification>"}) + "\n")
    assert svc(projects).listar(SID)[0]["estado"] == "termino"


def test_finished_notification_older_than_tail(tmp_path, projects, monkeypatch):
    """Transcripts enormes: la notificación de fin de un agente viejo queda lejos del final y igual cuenta."""
    from orquestador import subagentes as sa

    monkeypatch.setattr(sa, "PARENT_TAIL_BYTES", 4096)
    make_agent(projects, "viejo1", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_viejo", old=3600)
    parent = projects / "-proj" / f"{SID}.jsonl"
    filler = json.dumps({"type": "user", "message": {"content": "x" * 500}}) + "\n"
    parent.write_text(parent.read_text() + json.dumps({"type": "queue-operation", "content":
        "<task-notification>\n<task-id>viejo1</task-id>\n<tool-use-id>toolu_viejo</tool-use-id>\n"
        "<status>completed</status>\n</task-notification>"}) + "\n" + filler * 40)
    s = svc(projects)
    assert s.listar(SID)[0]["estado"] == "termino"
    parent.write_text(parent.read_text() + filler * 5)
    assert s.listar(SID)[0]["estado"] == "termino"


def test_listar_sin_completo_lee_solo_la_cola(tmp_path, projects, monkeypatch):
    """El vigía de trabas corre en el loop: nunca dispara la lectura completa de un transcript enorme."""
    from orquestador import subagentes as sa

    monkeypatch.setattr(sa, "PARENT_TAIL_BYTES", 4096)
    make_agent(projects, "nuevo1", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_nuevo")
    parent = projects / "-proj" / f"{SID}.jsonl"
    filler = json.dumps({"type": "user", "message": {"content": "x" * 500}}) + "\n"
    parent.write_text(parent.read_text() + filler * 200 + json.dumps({"type": "queue-operation", "content":
        "<task-id>nuevo1</task-id><tool-use-id>toolu_nuevo</tool-use-id><status>completed</status>"}) + "\n")
    leidos = []
    orig = sa._read_range

    def spy(path, a, b):
        leidos.append(b - a)
        return orig(path, a, b)

    monkeypatch.setattr(sa, "_read_range", spy)
    s = svc(projects)
    assert s.listar(SID, completo=False)[0]["estado"] == "termino"
    assert sum(leidos) <= 4096
    assert s.listar(SID)[0]["estado"] == "termino"


def _iso(epoch):
    from datetime import datetime, timezone
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace("+00:00", "Z")


def test_retomado_despues_de_terminar_vuelve_a_trabajando(tmp_path, projects):
    """Terminó (aviso de fin), lo retomaron con SendMessage y sigue escribiendo: no es «terminó»."""
    now = time.time()
    log = make_agent(projects, "retom1", [
        tu("SubagentHandback", {"message": "listo"}, "m1"),
        {"type": "user", "timestamp": "2026-10-01T19:01:00.000Z",
         "message": {"role": "user", "content": "The coordinator sent a message while you were working: seguí"}},
        {**tu("Read", {"file_path": "b.py"}, "m2"), "timestamp": _iso(now - 5)},
    ], tool_id="toolu_r1")
    os.utime(log, (now - 5, now - 5))
    parent = projects / "-proj" / f"{SID}.jsonl"
    parent.write_text(parent.read_text() + json.dumps({"type": "queue-operation", "timestamp": _iso(now - 300), "content":
        "<task-notification>\n<task-id>retom1</task-id>\n<tool-use-id>toolu_r1</tool-use-id>\n"
        "<status>completed</status>\n</task-notification>"}) + "\n")
    it = svc(projects).listar(SID)[0]
    assert it["estado"] == "trabajando" and it["paso"] == "Leyendo b.py"


def test_aviso_de_fin_posterior_a_la_ultima_escritura_es_termino(tmp_path, projects):
    log = make_agent(projects, "fin2", [tu("Read", {"file_path": "a.py"})], tool_id="toolu_f2")
    now = time.time()
    os.utime(log, (now - 60, now - 60))
    parent = projects / "-proj" / f"{SID}.jsonl"
    parent.write_text(parent.read_text() + json.dumps({"type": "queue-operation", "timestamp": _iso(now - 58), "content":
        "<task-notification>\n<task-id>fin2</task-id>\n<tool-use-id>toolu_f2</tool-use-id>\n"
        "<status>completed</status>\n</task-notification>"}) + "\n")
    assert svc(projects).listar(SID)[0]["estado"] == "termino"


def test_handback_seguido_de_un_mensaje_nuevo_no_es_termino(tmp_path, projects):
    make_agent(projects, "hb2", [
        tu("SubagentHandback", {"message": "listo"}, "m1"),
        {"type": "user", "timestamp": "2026-10-01T19:01:00.000Z",
         "message": {"role": "user", "content": [{"type": "text", "text": "The coordinator sent a message: seguí"}]}},
    ])
    it = svc(projects).listar(SID)[0]
    assert it["estado"] == "trabajando"


def test_aviso_consumido_tarde_no_cuenta_la_hora_del_consumo():
    """La copia «remove» del aviso trae la hora en que el padre lo leyó, no la del fin del agente."""
    from orquestador.subagentes import terminados

    body = "<task-notification>\\n<task-id>ag1</task-id>\\n<status>completed</status>\\n</task-notification>"
    enq = '{"type":"queue-operation","operation":"enqueue","timestamp":"2026-12-08T18:00:00.000Z","content":"' + body + '"}'
    rem = '{"type":"queue-operation","operation":"remove","timestamp":"2026-12-08T18:05:00.000Z","content":"' + body + '"}'
    got = terminados(enq + "\n" + rem)
    assert got["ag1"] == iso_epoch("2026-12-08T18:00:00.000Z")


def test_linea_con_separador_unicode_no_se_parte():
    from orquestador.subagentes import terminados

    linea = ('{"type":"attachment","attachment":{"prompt":"<task-id>ag2</task-id> <status>completed</status> '
             'resumen otra"},"timestamp":"2026-12-08T18:00:00.000Z"}')
    assert terminados(linea)["ag2"] == iso_epoch("2026-12-08T18:00:00.000Z")


def iso_epoch(s):
    from orquestador.subagentes import iso_a_epoch
    return iso_a_epoch(s)
