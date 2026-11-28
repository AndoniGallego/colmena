import hashlib
import json
import re

import pytest
from fastapi.testclient import TestClient

from biblioteca_support import SECRET, Env, use, result
from conftest import PIN
from orquestador import biblioteca as bib
from orquestador.biblioteca_viewer import create_viewer_app
from orquestador.config import hash_pin

MD_JS = "window.x=1;" * 500
MM_JS = "window.__mermaid={};" * 500


@pytest.fixture
def env(tmp_path):
    e = Env(tmp_path)
    e.cfg.pin = hash_pin(PIN)
    return e


def seed_md(env, body):
    md = env.file("n.md", body)
    t = env.tid()
    env.append([use(t, "SendUserFile", {"files": [md]}), result(t)])
    env.lib.index_all()
    return next(i for i in env.lib.items.values() if i["kind"] == "markdown")


def viewer(env, static):
    app = create_viewer_app(env.lib, SECRET, lambda: env.epoch[0], env.cfg, static_dir=static)
    return TestClient(app, client=("127.0.0.1", 1), base_url="https://h.ts.net:8445")


def url_for(env, item, rel=""):
    exp, sig = bib.make_token(SECRET, item["id"], env.epoch[0])
    return f"/v/{item['id']}/{exp}/{sig}/{rel}"


def static_with_bundle(tmp_path, mermaid=True):
    static = tmp_path / "est"
    static.mkdir()
    (static / "visor-md.js").write_text(MD_JS)
    if mermaid:
        (static / "visor-mermaid.js").write_text(MM_JS)
    return static


def name_of(prefix, body):
    return f"{prefix}-{hashlib.sha256(body.encode()).hexdigest()[:16]}.js"


def test_md_is_markdown_kind_and_servible(env):
    item = seed_md(env, "# Hola\n")
    assert item["mime"] == "text/markdown"
    view = env.lib.view_of(item)
    assert view["kind"] == "markdown" and view["servible"] and view["src"].startswith("https://h.ts.net:8445/v/")


def test_markdown_page_csp_and_escaped_json(env, tmp_path):
    evil = "# t\n</script><script>alert(1)</script> <!--   & \n```mermaid\ngraph TD; A-->B\n```"
    item = seed_md(env, evil)
    with viewer(env, static_with_bundle(tmp_path)) as c:
        r = c.get(url_for(env, item))
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    csp = r.headers["content-security-policy"]
    assert csp.startswith("sandbox allow-scripts;") and "script-src " in csp
    assert "unsafe-eval" not in csp and "allow-same-origin" not in csp and "https://c" not in csp
    assert "frame-ancestors https://h.ts.net:8444" in csp
    assert r.text.count("</script>") == 2 and "<script>alert" not in r.text
    m = re.search(r'<script id="md-data" type="application/json">(.*?)</script>', r.text, re.S)
    assert json.loads(m.group(1)) == {"text": evil}
    assert f'<script src="/_visor/{name_of("md", MD_JS)}"></script>' in r.text
    assert f'data-mermaid="/_visor/{name_of("mermaid", MM_JS)}"' in r.text


def test_bundle_has_stable_hashed_route_immutable_and_gzip_without_token(env, tmp_path):
    static = static_with_bundle(tmp_path)
    with viewer(env, static) as c:
        path = f"/_visor/{name_of('md', MD_JS)}"
        r = c.get(path, headers={"Accept-Encoding": "gzip"})
        assert r.status_code == 200 and r.headers["content-encoding"] == "gzip"
        assert r.headers["cache-control"] == "public, max-age=31536000, immutable"
        assert r.headers["content-type"].startswith("text/javascript") and r.headers["vary"] == "Accept-Encoding"
        assert r.headers["cross-origin-resource-policy"] == "cross-origin"
        assert r.text == MD_JS
        raw = c.get(path, headers={"Accept-Encoding": "identity"})
        assert "content-encoding" not in raw.headers and raw.text == MD_JS
        assert int(r.headers["content-length"]) < len(MD_JS)
        assert c.get(f"/_visor/{name_of('mermaid', MM_JS)}").status_code == 200
        assert c.get("/_visor/md-0000000000000000.js").status_code == 404
        assert c.get("/_visor/../visor-md.js").status_code == 404
        assert c.get("/_visor/visor-md.js").status_code == 404


def test_bundle_route_is_rate_limited(env, tmp_path, monkeypatch):
    monkeypatch.setattr(bib, "MAX_ASSETS_PER_TOKEN", 3)
    with viewer(env, static_with_bundle(tmp_path)) as c:
        path = f"/_visor/{name_of('md', MD_JS)}"
        codes = [c.get(path).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]


def test_old_per_item_script_route_is_gone(env, tmp_path):
    item = seed_md(env, "# x")
    with viewer(env, static_with_bundle(tmp_path)) as c:
        assert c.get(url_for(env, item, "_visor-md.js")).status_code == 404
        assert c.get(url_for(env, item, "otro.js")).status_code == 404


def test_markdown_without_mermaid_bundle_still_renders(env, tmp_path):
    item = seed_md(env, "# x")
    with viewer(env, static_with_bundle(tmp_path, mermaid=False)) as c:
        r = c.get(url_for(env, item))
    assert "data-mermaid" not in r.text and "/_visor/md-" in r.text


def test_markdown_without_bundle_shows_notice(env, tmp_path):
    item = seed_md(env, "# x")
    with viewer(env, tmp_path / "nada") as c:
        r = c.get(url_for(env, item))
        assert r.status_code == 200 and "_visor" not in r.text
        assert "No pude armar el visor" in r.text
