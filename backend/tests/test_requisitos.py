"""Chequeo de requisitos de Colmena: sin red, con el doble del InstaladorCtx."""
from pathlib import Path

import pytest
from test_instalador import FakeCtx

from orquestador.instalador import ejecutar_instalador
from orquestador.requisitos import UV_OFICIAL, HERDR_OFICIAL, chequear, chequeo_inicial

SYSTEMD_OK = (("/usr/bin/systemctl", "--user", "show-environment"), None)


def _ctx(tmp_path: Path, *, which: dict | None = None, correr: dict | None = None, linger: bool = True,
         plataforma: str = "linux", python=(3, 12, 1), confirmaciones=None) -> FakeCtx:
    base = {
        "systemctl": "/usr/bin/systemctl",
        "uv": "/h/.local/bin/uv",
        "node": "/usr/bin/node",
        "npm": "/usr/bin/npm",
        "claude": "/h/.local/bin/claude",
        "herdr": "/h/.local/bin/herdr",
        "tailscale": "/usr/bin/tailscale",
        "glab": "/usr/bin/glab",
    }
    base.update(which or {})
    salidas = {
        (("/usr/bin/systemctl", "--version"), None): (0, "systemd 255 (255.4-1ubuntu8)\n+PAM", ""),
        (("/h/.local/bin/uv", "--version"), None): (0, "uv 0.9.2\n", ""),
        (("/usr/bin/node", "--version"), None): (0, "v22.3.0\n", ""),
        (("/usr/bin/npm", "--version"), None): (0, "10.8.1\n", ""),
        (("/h/.local/bin/claude", "--version"), None): (0, "2.1.0 (Claude Code)\n", ""),
        (("/h/.local/bin/herdr", "--version"), None): (0, "herdr 0.4.0\n", ""),
        (("/usr/bin/tailscale", "version"), None): (0, "1.80.2\n  tailscale commit: abc\n", ""),
        (("/usr/bin/glab", "--version"), None): (0, "glab 1.50.0 (2025-01-01)\n", ""),
    }
    salidas.update(correr or {})
    home = tmp_path / "home"
    ctx = FakeCtx(home=home, repo_root=tmp_path / "repo", data_dir=tmp_path / "data",
                  which_map=base, correr_map=salidas, confirmaciones=confirmaciones)
    ctx.plataforma = plataforma
    ctx.version_python = python
    ctx.dir_linger = tmp_path / "linger"
    ctx.dir_linger.mkdir()
    if linger:
        (ctx.dir_linger / ctx.usuario()).touch()
    return ctx


def _por_clave(resultados):
    return {r.req.clave: r for r in resultados}


def test_todo_instalado_muestra_versiones(tmp_path):
    r = _por_clave(chequear(_ctx(tmp_path)))
    assert all(x.ok for x in r.values())
    assert r["systemd"].version == "255"
    assert r["node"].version == "22.3.0"
    assert r["claude"].version == "2.1.0"
    assert r["tailscale"].version == "1.80.2"
    assert r["glab"].version == "1.50.0"
    assert r["python"].version == "3.12.1"


def test_obligatorios_y_opcionales_segun_como_los_usa_colmena(tmp_path):
    r = _por_clave(chequear(_ctx(tmp_path)))
    obligatorios = {k for k, x in r.items() if x.req.obligatorio}
    assert obligatorios == {"linux", "systemd", "python", "uv", "node", "npm", "claude"}
    assert {"linger", "herdr", "tailscale", "glab"} == set(r) - obligatorios


def test_faltan_opcionales_no_cortan(tmp_path, capsys):
    ctx = _ctx(tmp_path, which={"herdr": None, "tailscale": None, "glab": None}, linger=False)
    assert chequeo_inicial(ctx, ofrecer=False) is True
    texto = "\n".join(ctx.impresiones)
    assert "Tailscale" in texto and "opcional" in texto
    assert "celu" in texto  # para qué sirve
    assert "loginctl enable-linger" in texto


def test_falta_obligatorio_corta_y_dice_como_conseguirlo(tmp_path):
    ctx = _ctx(tmp_path, which={"claude": None})
    assert chequeo_inicial(ctx, ofrecer=False) is False
    texto = "\n".join(ctx.impresiones)
    assert "Claude Code" in texto and "obligatorio" in texto
    assert "claude.ai/install.sh" in texto


def test_node_viejo_cuenta_como_falta(tmp_path):
    ctx = _ctx(tmp_path, correr={(("/usr/bin/node", "--version"), None): (0, "v18.19.0\n", "")})
    r = _por_clave(chequear(ctx))
    assert not r["node"].ok
    assert "20" in r["node"].nota
    assert chequeo_inicial(ctx, ofrecer=False) is False


def test_python_viejo_cuenta_como_falta(tmp_path):
    r = _por_clave(chequear(_ctx(tmp_path, python=(3, 9, 7))))
    assert not r["python"].ok


def test_no_linux_corta_sin_correr_nada(tmp_path):
    ctx = _ctx(tmp_path, plataforma="darwin")
    assert chequeo_inicial(ctx, ofrecer=True) is False
    assert ctx.comandos == []
    assert any("Linux" in l for l in ctx.impresiones)


def test_sin_systemd_de_usuario_corta_claro(tmp_path):
    ctx = _ctx(tmp_path, correr={SYSTEMD_OK: (1, "", "Failed to connect to bus")})
    assert chequeo_inicial(ctx, ofrecer=True) is False
    assert any("systemd de usuario" in l for l in ctx.impresiones)
    assert not any(c[0][:2] == ["sh", "-c"] for c in ctx.comandos)


def test_ofrece_herdr_con_comando_oficial_y_no_corre_sin_confirmar(tmp_path):
    ctx = _ctx(tmp_path, which={"herdr": None}, confirmaciones=[False])
    assert chequeo_inicial(ctx, ofrecer=True) is True
    assert any(HERDR_OFICIAL in l for l in ctx.impresiones)
    assert not any(c[0][:2] == ["sh", "-c"] for c in ctx.comandos)


def test_herdr_confirmado_corre_el_metodo_oficial(tmp_path):
    ctx = _ctx(tmp_path, which={"herdr": None}, confirmaciones=[True])
    assert chequeo_inicial(ctx, ofrecer=True) is True
    assert (["sh", "-c", HERDR_OFICIAL], None) in ctx.comandos
    i = next(i for i, l in enumerate(ctx.impresiones) if HERDR_OFICIAL in l)
    assert i >= 0  # el comando se mostró antes de correrlo


def test_uv_falta_se_ofrece_y_si_se_instala_sigue(tmp_path):
    ctx = _ctx(tmp_path, which={"uv": None}, confirmaciones=[True])
    orig = ctx.correr

    def correr(cmd, cwd=None, timeout=None):
        rc = orig(cmd, cwd, timeout)
        if cmd == ["sh", "-c", UV_OFICIAL]:
            ctx.which_map["uv"] = "/h/.local/bin/uv"
        return rc

    ctx.correr = correr
    assert chequeo_inicial(ctx, ofrecer=True) is True
    assert (["sh", "-c", UV_OFICIAL], None) in ctx.comandos


def test_instalado_fuera_del_path_avisa(tmp_path):
    ctx = _ctx(tmp_path, which={"herdr": None}, confirmaciones=[True])
    local = ctx.home / ".local" / "bin"
    local.mkdir(parents=True)
    (local / "herdr").touch()
    assert chequeo_inicial(ctx, ofrecer=True) is True
    assert any("PATH" in l for l in ctx.impresiones)


def test_nunca_ofrece_lo_que_pide_sudo(tmp_path):
    ctx = _ctx(tmp_path, which={"tailscale": None, "glab": None, "node": None, "npm": None},
               linger=False, confirmaciones=[True] * 10)
    chequeo_inicial(ctx, ofrecer=True)
    corridos = [c[0] for c in ctx.comandos if c[0][:2] == ["sh", "-c"]]
    assert corridos == []
    assert not any("sudo" in " ".join(c[0]) for c in ctx.comandos)
    assert not any(c[0][0] in ("tailscale", "/usr/bin/tailscale") and c[0][1:] != ["version"] for c in ctx.comandos)


def test_sin_ofrecer_no_pregunta(tmp_path):
    ctx = _ctx(tmp_path, which={"herdr": None}, confirmaciones=[True])
    assert chequeo_inicial(ctx, ofrecer=False) is True
    assert ctx._confirmaciones == [True]


def test_instalador_corta_antes_de_tocar_nada_si_falta_obligatorio(tmp_path):
    ctx = _ctx(tmp_path, which={"npm": None})
    assert ejecutar_instalador(ctx, chequeo=True) == 1
    assert not any(c[0][:1] == ["npm"] for c in ctx.comandos)
    assert ctx.escrituras == []
    assert not ctx.data_dir.exists()


def test_chequear_suelto_desde_el_cli(monkeypatch):
    from orquestador import cli, instalador

    llamado = []
    monkeypatch.setattr(instalador, "chequear_requisitos", lambda: llamado.append(1) or 0)
    monkeypatch.setattr("sys.argv", ["orquestador", "instalar", "--chequear"])
    with pytest.raises(SystemExit) as e:
        cli.main()
    assert e.value.code == 0 and llamado == [1]
