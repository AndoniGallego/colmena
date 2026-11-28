import threading
import time

import pytest
from fastapi.testclient import TestClient

from biblioteca_support import SECRET, Env, result, use
from conftest import PIN
from orquestador import biblioteca as bib
from orquestador.biblioteca_viewer import create_viewer_app
from orquestador.config import hash_pin
from orquestador.office_pdf import FAIL_TTL, MSG_BUSY, MSG_FAIL, OfficeError
from test_office_pdf import DOCX, Runner, conv


def test_any_runner_exception_is_the_spec_message(tmp_path):
    c = conv(tmp_path, Runner(boom=ValueError("raro")))
    with pytest.raises(OfficeError) as e:
        c.convert(DOCX, "docx")
    assert str(e.value) == MSG_FAIL


def test_failure_is_remembered_by_hash_for_minutes(tmp_path):
    run = Runner(rc=1)
    now = [1000.0]
    c = conv(tmp_path, run, clock=lambda: now[0])
    for _ in range(3):
        with pytest.raises(OfficeError) as e:
            c.convert(DOCX, "docx")
        assert str(e.value) == MSG_FAIL
    assert len(run.calls) == 1
    now[0] += FAIL_TTL + 1
    with pytest.raises(OfficeError):
        c.convert(DOCX, "docx")
    assert len(run.calls) == 2


def test_other_hash_while_converting_is_rejected_right_away(tmp_path):
    gate, started = threading.Event(), threading.Event()

    class Blocking(Runner):
        def __call__(self, argv, timeout):
            started.set()
            gate.wait(5)
            return super().__call__(argv, timeout)

    run = Blocking()
    c = conv(tmp_path, run)
    first = []
    t = threading.Thread(target=lambda: first.append(c.convert(DOCX, "docx")))
    t.start()
    assert started.wait(5)
    t0 = time.monotonic()
    with pytest.raises(OfficeError) as e:
        c.convert(DOCX + b"otro", "docx")
    assert str(e.value) == MSG_BUSY and time.monotonic() - t0 < 1
    gate.set()
    t.join()
    assert first and len(run.calls) == 1


def test_uses_its_own_single_thread_pool(tmp_path):
    names = []

    class Spy(Runner):
        def __call__(self, argv, timeout):
            names.append(threading.current_thread().name)
            return super().__call__(argv, timeout)

    conv(tmp_path, Spy()).convert(DOCX, "docx")
    assert names and names[0].startswith("office-pdf") and threading.current_thread().name != names[0]


class Exploding:
    def available(self):
        return True

    def convert(self, data, ext):
        raise RuntimeError("boom")


def test_viewer_never_500_and_answers_html_page(tmp_path):
    env = Env(tmp_path)
    env.cfg.pin = hash_pin(PIN)
    path = env.file("a.docx", DOCX)
    t = env.tid()
    env.append([use(t, "SendUserFile", {"files": [path]}), result(t)])
    env.lib.index_all()
    item = next(i for i in env.lib.items.values() if i["kind"] == "office")
    exp, sig = bib.make_token(SECRET, item["id"], env.epoch[0])
    app = create_viewer_app(env.lib, SECRET, lambda: env.epoch[0], env.cfg, office=Exploding())
    with TestClient(app, client=("127.0.0.1", 1), base_url="https://h.ts.net:8445") as c:
        r = c.get(f"/v/{item['id']}/{exp}/{sig}/")
    assert r.status_code == 422 and r.headers["content-type"].startswith("text/html")
    assert "No pude abrir este archivo" in r.text and "<script" not in r.text
