import threading
import time

import pytest
from fastapi.testclient import TestClient

from biblioteca_support import SECRET, Env, result, use
from conftest import PIN
from orquestador import biblioteca as bib
from orquestador.biblioteca_viewer import create_viewer_app
from orquestador.config import hash_pin
from orquestador.office_pdf import MSG_FAIL, MSG_NO_OFFICE, OfficeConverter, OfficeError

DOCX = b"PK\x03\x04" + b"0" * 50
PDF = b"%PDF-1.4\nfake\n%%EOF"


class Runner:
    """Ejecutor falso de soffice: deja un PDF donde el comando lo pide."""

    def __init__(self, pdf=PDF, rc=0, delay=0.0, boom=None):
        self.calls = []
        self.pdf, self.rc, self.delay, self.boom = pdf, rc, delay, boom

    def __call__(self, argv, timeout):
        self.calls.append((argv, timeout))
        if self.delay:
            time.sleep(self.delay)
        if self.boom:
            raise self.boom
        outdir = argv[argv.index("--outdir") + 1]
        src = argv[-1]
        if self.pdf is not None:
            stem = src.rsplit("/", 1)[-1].rsplit(".", 1)[0]
            with open(f"{outdir}/{stem}.pdf", "wb") as fh:
                fh.write(self.pdf)
        return self.rc


def conv(tmp_path, runner, which="/usr/bin/soffice", **kw):
    return OfficeConverter(tmp_path / "data", runner=runner, which=lambda _n: which, **kw)


def test_converts_with_expected_command_and_caches(tmp_path):
    run = Runner()
    c = conv(tmp_path, run)
    first = c.convert(DOCX, "docx")
    assert first.read_bytes() == PDF and first.parent == tmp_path / "data" / "office-pdf"
    argv, timeout = run.calls[0]
    assert argv[0] == "/usr/bin/soffice" and "--headless" in argv and "--norestore" in argv
    assert "--convert-to" in argv and argv[argv.index("--convert-to") + 1] == "pdf"
    assert any(a.startswith("-env:UserInstallation=file://" + str(tmp_path / "data")) for a in argv)
    assert timeout == 60
    assert c.convert(DOCX, "docx") == first and len(run.calls) == 1
    c.convert(DOCX + b"x", "docx")
    assert len(run.calls) == 2


def test_no_soffice_message(tmp_path):
    c = conv(tmp_path, Runner(), which=None)
    assert c.available() is False
    with pytest.raises(OfficeError) as e:
        c.convert(DOCX, "docx")
    assert str(e.value) == MSG_NO_OFFICE == "Para ver este archivo hace falta LibreOffice"


@pytest.mark.parametrize("run", [Runner(rc=1), Runner(pdf=None), Runner(pdf=b"no soy pdf"),
                                 Runner(boom=TimeoutError("vencio")), Runner(boom=OSError("nope"))])
def test_failure_timeout_and_garbage_give_clear_error(tmp_path, run):
    c = conv(tmp_path, run)
    with pytest.raises(OfficeError) as e:
        c.convert(DOCX, "docx")
    assert str(e.value) == MSG_FAIL == "No pude abrir este archivo"
    assert not list((tmp_path / "data" / "office-pdf").glob("*.pdf"))
    # el fallo se recuerda por hash: el segundo intento no vuelve a correr soffice
    with pytest.raises(OfficeError):
        c.convert(DOCX, "docx")
    assert len(run.calls) == 1


def test_oversize_input_is_refused_without_running(tmp_path):
    run = Runner()
    c = conv(tmp_path, run, max_input=100)
    with pytest.raises(OfficeError):
        c.convert(b"PK\x03\x04" + b"0" * 200, "docx")
    assert run.calls == []


def test_two_simultaneous_requests_convert_once(tmp_path):
    run = Runner(delay=0.3)
    c = conv(tmp_path, run)
    out = []
    ts = [threading.Thread(target=lambda: out.append(c.convert(DOCX, "docx"))) for _ in range(2)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(run.calls) == 1 and out[0] == out[1]


@pytest.fixture
def env(tmp_path):
    e = Env(tmp_path)
    e.cfg.pin = hash_pin(PIN)
    return e


def seed_office(env, name="informe.docx", data=DOCX):
    path = env.file(name, data)
    t = env.tid()
    env.append([use(t, "SendUserFile", {"files": [path]}), result(t)])
    env.lib.index_all()
    return next(i for i in env.lib.items.values() if i["kind"] == "office")


def viewer(env, converter):
    app = create_viewer_app(env.lib, SECRET, lambda: env.epoch[0], env.cfg, office=converter)
    return TestClient(app, client=("127.0.0.1", 1), base_url="https://h.ts.net:8445")


def url_for(env, item):
    exp, sig = bib.make_token(SECRET, item["id"], env.epoch[0])
    return f"/v/{item['id']}/{exp}/{sig}/"


@pytest.mark.parametrize("ext", ["docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "ods", "odp"])
def test_extensions_are_office(env, ext):
    data = b"\xd0\xcf\x11\xe0" + b"0" * 20 if ext in ("doc", "xls", "ppt") else DOCX
    item = seed_office(env, f"a.{ext}", data)
    assert item["kind"] == "office"


def test_office_not_a_zip_or_ole_is_rejected(env):
    path = env.file("falso.docx", b"hola, no soy office")
    t = env.tid()
    env.append([use(t, "SendUserFile", {"files": [path]}), result(t)])
    env.lib.index_all()
    item = next(iter(env.lib.items.values()))
    assert item["allowed"] is False


def test_viewer_serves_pdf_with_pdf_csp(env, tmp_path):
    item = seed_office(env)
    with viewer(env, conv(tmp_path, Runner())) as c:
        r = c.get(url_for(env, item))
    assert r.status_code == 200 and r.content == PDF
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-security-policy"] == "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    assert r.headers["content-disposition"] == "inline"


def test_viewer_conversion_error_is_clear_and_does_not_crash(env, tmp_path):
    item = seed_office(env)
    with viewer(env, conv(tmp_path, Runner(rc=1))) as c:
        r = c.get(url_for(env, item))
        assert r.status_code == 422 and "No pude abrir este archivo" in r.text
        assert c.get(url_for(env, item)).status_code == 422


def test_view_without_soffice_is_not_servible_with_message(env, tmp_path):
    item = seed_office(env)
    env.lib.office_available = lambda: False
    view = env.lib.view_of(item)
    assert view["servible"] is False and view["motivo"] == "Para ver este archivo hace falta LibreOffice"
    env.lib.office_available = lambda: True
    assert env.lib.view_of(item)["servible"] is True
