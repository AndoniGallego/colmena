"""La app real traduce sus errores cuando la pantalla pide inglés."""
from test_security import make_client


def test_login_fallido_en_ingles(cfg, tmp_path, handoffs):
    c = make_client(cfg, tmp_path, handoffs)
    r = c.post("/api/login", json={"pin": "000000000"}, headers={"X-Colmena-Idioma": "en"})
    assert r.status_code == 401
    assert r.json() == {"detail": "Wrong PIN", "detail_original": "PIN incorrecto"}


def test_login_fallido_sin_idioma_sigue_en_castellano(cfg, tmp_path, handoffs):
    c = make_client(cfg, tmp_path, handoffs)
    r = c.post("/api/login", json={"pin": "000000000"})
    assert r.json() == {"detail": "PIN incorrecto"}


def test_cuerpo_grande_en_ingles(cfg, tmp_path, handoffs):
    c = make_client(cfg, tmp_path, handoffs)
    r = c.post("/api/login", content=b"x" * 70000, headers={"X-Colmena-Idioma": "en"})
    assert r.status_code == 413
    assert r.json()["detail"] == "request body too large"
