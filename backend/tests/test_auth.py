
from fastapi.testclient import TestClient

from conftest import ORIGIN, PIN
from orquestador import auth


def test_cidr_denied_returns_403(app):
    with TestClient(app, base_url="https://testserver", headers=ORIGIN, client=("8.8.8.8", 1)) as c:
        assert c.get("/api/board").status_code == 403
        assert c.post("/api/login", json={"pin": PIN}).status_code == 403
        assert c.get("/").status_code == 403


def test_ip_allowed():
    nets = auth.parse_networks(["127.0.0.0/8", "100.64.0.0/10"])
    assert auth.ip_allowed("100.100.1.1", nets)
    assert auth.ip_allowed("::ffff:127.0.0.1", nets)
    assert not auth.ip_allowed("192.168.1.5", nets)
    assert not auth.ip_allowed("testclient", nets)
    assert not auth.ip_allowed(None, nets)


def test_api_requires_cookie(client):
    assert client.get("/api/board").status_code == 401
    assert client.get("/api/events").status_code == 401
    assert client.post("/api/focus", json={"tab_id": "w1:t1"}).status_code == 401


def test_login_flow(client):
    assert client.post("/api/login", json={"pin": "0000"}).status_code == 401
    r = client.post("/api/login", json={"pin": PIN})
    assert r.status_code == 200
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/me").status_code == 200
    client.post("/api/logout")
    assert client.get("/api/me").status_code == 401


def test_forged_cookie_rejected(client):
    client.cookies.set(auth.COOKIE_NAME, "9999999999.deadbeef")
    assert client.get("/api/me").status_code == 401


def test_session_signature_and_expiry():
    token = auth.sign_session(b"k", now=1000)
    assert auth.valid_session(b"k", token, now=1001)
    assert not auth.valid_session(b"otra", token, now=1001)
    assert not auth.valid_session(b"k", token, now=1000 + auth.COOKIE_TTL + 1)


def test_rate_limit_locks_after_five_failures(client):
    for _ in range(5):
        assert client.post("/api/login", json={"pin": "bad"}).status_code == 401
    r = client.post("/api/login", json={"pin": PIN})
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_limiter_unlocks_with_clock():
    now = [0.0]
    limiter = auth.LoginLimiter(clock=lambda: now[0])
    for _ in range(auth.MAX_FAILURES):
        limiter.fail("ip")
    assert limiter.retry_after("ip") > 0
    now[0] += auth.LOCK_SECONDS + 1
    assert limiter.retry_after("ip") == 0
    limiter.fail("ip")
    assert limiter.retry_after("ip") == 0


def _comprobar(limiter, ip, correcto, **kw):
    import asyncio
    return asyncio.run(limiter.comprobar(ip, lambda: correcto, **kw))


def test_comprobar_pin_correcto_limpia_los_fallos():
    limiter = auth.LoginLimiter(clock=lambda: 0.0)
    assert _comprobar(limiter, "1.1.1.1", False) == (0, False)
    assert limiter.failures["1.1.1.1"] == 1
    assert _comprobar(limiter, "1.1.1.1", True) == (0, True)
    assert "1.1.1.1" not in limiter.failures


def test_comprobar_bloquea_tras_el_tope_y_no_verifica_mientras_dura():
    limiter = auth.LoginLimiter(clock=lambda: 0.0)
    for _ in range(auth.MAX_FAILURES):
        assert _comprobar(limiter, "2.2.2.2", False) == (0, False)
    llamadas = []
    import asyncio
    espera, ok = asyncio.run(limiter.comprobar("2.2.2.2", lambda: llamadas.append(1) or True))
    assert ok is False and espera == int(auth.LOCK_SECONDS) + 1 and llamadas == []


def test_comprobar_antes_puede_frenar_sin_contar_un_fallo():
    limiter = auth.LoginLimiter(clock=lambda: 0.0)
    assert _comprobar(limiter, "3.3.3.3", True, antes=lambda: 7) == (7, False)
    assert "3.3.3.3" not in limiter.failures
    assert _comprobar(limiter, "3.3.3.3", True, antes=lambda: 0) == (0, True)
