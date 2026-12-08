import copy
import hashlib
import json
import os
import subprocess
from datetime import datetime
from pathlib import Path

import pytest
from conftest import UNITS_FALSAS

from orquestador import kit_instalador as ki
from orquestador.kit_instalador import (
    KIT_DIR,
    MARCA_HOOK,
    KitInvalido,
    Reporte,
    aplicar_links,
    destinos,
    escribir_settings,
    fusionar_hooks,
    fusionar_statusline,
    hooks_deseados,
    instalar_kit,
    items_kit,
)


UNITS = UNITS_FALSAS


@pytest.fixture(autouse=True)
def _units_config(units_en_config):
    return units_en_config


def _kit(tmp_path: Path) -> Path:
    kit = tmp_path / "kit"
    for rel in (
        "bin/kit-update-all",
        "statusline/andokit-statusline",
        "reglas/trabajo/estado-sesion.md",
        "ganchos/andokit-stop-bloques.sh",
        "skills/orquestador/SKILL.md",
    ):
        p = kit / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("x\n", encoding="utf-8")
    return kit


@pytest.fixture
def entorno(tmp_path):
    kit = _kit(tmp_path)
    viejo = tmp_path / "andokit"
    viejo.mkdir()
    home = tmp_path / "home"
    d = destinos(
        {"ANDOKIT_NO_CONFIG_LOCAL": "1", "ANDOKIT_REPO_VIEJO": str(viejo)}, home, kit
    )
    return kit, viejo, home, d


def _instalar(kit, d, modo="instalar"):
    rep = Reporte(lineas=[])
    aplicar_links(
        items_kit(kit, d), d, modo, rep, d.state / "backup" / "t", kit_dir=kit
    )
    return rep


def test_destinos_defaults(entorno):
    _, _, home, d = entorno
    assert d.rules == home / ".claude" / "rules"
    assert d.hooks == home / ".claude" / "hooks"
    assert d.skills == home / ".claude" / "skills"
    assert d.settings == home / ".claude" / "settings.json"
    assert d.state == home / ".local" / "state" / "andokit"
    assert d.bin == home / ".local" / "bin"
    assert d.systemd == home / ".config" / "systemd" / "user"


def test_config_local_pisa_entorno(tmp_path):
    kit = _kit(tmp_path)
    (kit / "config.local").write_text(
        'ANDOKIT_SETTINGS="$HOME/canario.json"\n', encoding="utf-8"
    )
    d = destinos({"ANDOKIT_SETTINGS": "/otro.json"}, tmp_path / "home", kit)
    assert d.settings == tmp_path / "home" / "canario.json"


def test_config_local_ignorado_con_guarda(tmp_path):
    kit = _kit(tmp_path)
    (kit / "config.local").write_text(
        "ANDOKIT_SETTINGS=~/canario.json\n", encoding="utf-8"
    )
    d = destinos({"ANDOKIT_NO_CONFIG_LOCAL": "1"}, tmp_path / "home", kit)
    assert d.settings == tmp_path / "home" / ".claude" / "settings.json"


def test_instala_links(entorno):
    kit, _, _, d = entorno
    rep = _instalar(kit, d)
    assert not rep.fallo
    assert os.readlink(d.rules / "estado-sesion.md") == str(
        kit / "reglas/trabajo/estado-sesion.md"
    )
    assert os.readlink(d.hooks / "andokit-stop-bloques.sh") == str(
        kit / "ganchos/andokit-stop-bloques.sh"
    )
    assert os.readlink(d.skills / "orquestador") == str(kit / "skills/orquestador")
    assert os.readlink(d.bin / "kit-update-all") == str(
        kit / "bin/kit-update-all"
    )
    assert os.readlink(d.bin / "andokit-statusline") == str(
        kit / "statusline/andokit-statusline"
    )


def test_migra_links_viejos_sin_respaldo(entorno):
    kit, viejo, _, d = entorno
    d.rules.mkdir(parents=True)
    os.symlink(viejo / "rules" / "estado-sesion.md", d.rules / "estado-sesion.md")
    _instalar(kit, d)
    assert os.readlink(d.rules / "estado-sesion.md") == str(
        kit / "reglas/trabajo/estado-sesion.md"
    )
    assert not (d.state / "backup").exists()


def test_ajeno_se_respalda(entorno):
    kit, _, _, d = entorno
    d.rules.mkdir(parents=True)
    (d.rules / "estado-sesion.md").write_text("mío\n", encoding="utf-8")
    _instalar(kit, d)
    assert (d.state / "backup" / "t" / "rules" / "estado-sesion.md").read_text(
        encoding="utf-8"
    ) == "mío\n"
    assert os.readlink(d.rules / "estado-sesion.md") == str(
        kit / "reglas/trabajo/estado-sesion.md"
    )


def test_link_ajeno_se_respalda(entorno):
    kit, _, _, d = entorno
    d.rules.mkdir(parents=True)
    os.symlink("/x/otra-regla.md", d.rules / "estado-sesion.md")
    _instalar(kit, d)
    assert (
        os.readlink(d.state / "backup" / "t" / "rules" / "estado-sesion.md")
        == "/x/otra-regla.md"
    )


def test_saca_huerfanos_del_repo_viejo(entorno):
    kit, viejo, _, d = entorno
    d.skills.mkdir(parents=True)
    os.symlink(viejo / "skills" / "mis-tickets", d.skills / "mis-tickets")
    os.symlink("/x/acmekit-skill", d.skills / "acmekit-skill")
    rep = _instalar(kit, d, "check")
    assert rep.drift
    assert any(ln.startswith("SOBRA") and "mis-tickets" in ln for ln in rep.lineas)
    _instalar(kit, d)
    assert not os.path.lexists(d.skills / "mis-tickets")
    assert os.readlink(d.skills / "acmekit-skill") == "/x/acmekit-skill"


def test_destino_duplicado_aborta(entorno):
    kit, _, _, d = entorno
    (kit / "statusline" / "kit-update-all").write_text("x\n", encoding="utf-8")
    with pytest.raises(KitInvalido):
        items_kit(kit, d)
    assert not d.rules.exists()


def test_check_limpio_despues_de_instalar(entorno):
    kit, _, _, d = entorno
    _instalar(kit, d)
    rep = _instalar(kit, d, "check")
    assert not rep.drift
    assert all(ln.startswith("OK") for ln in rep.lineas)


@pytest.mark.parametrize("modo", ["check", "ensayo"])
def test_check_y_ensayo_no_escriben(entorno, modo):
    kit, viejo, home, d = entorno
    d.skills.mkdir(parents=True)
    os.symlink(viejo / "skills" / "mis-tickets", d.skills / "mis-tickets")
    antes = sorted(str(p) for p in home.rglob("*"))
    _instalar(kit, d, modo)
    assert sorted(str(p) for p in home.rglob("*")) == antes


# --- Tarea 7: settings.json, statusline y units ---


COLMENA = {
    "hooks": [
        {
            "type": "command",
            "command": "COLMENA_GANCHO_ORIGEN=x python3 /c/colmena_gancho.py",
        }
    ]
}
ACMEKIT = {
    "matcher": "Bash",
    "hooks": [{"type": "command", "command": "/k/acmekit-post.sh"}],
}


def _settings_base(hooks_dir: Path) -> dict:
    return {
        "env": {"A": "1"},
        "permissions": {"allow": ["Bash(ls)"]},
        "hooks": {
            "PreToolUse": [COLMENA],
            "Stop": [
                COLMENA,
                {
                    "hooks": [
                        {
                            "type": "command",
                            "command": "/old/andokit-stop-bloques.sh",
                            "timeout": 99,
                        }
                    ]
                },
            ],
            "PostToolUse": [ACMEKIT],
        },
    }


def _sha(p: Path) -> str:
    return hashlib.sha256(p.resolve().read_bytes()).hexdigest()


def _deploy(tmp_path: Path) -> Path:
    dep = tmp_path / "deploy"
    dep.mkdir(exist_ok=True)
    for u in UNITS:
        (dep / u).write_text(f"[Unit]\nDescription={u}\n", encoding="utf-8")
    return dep


def _correr_kit(tmp_path, d, modo="instalar", kit=None, llamadas=None):
    out: list[str] = []
    llamadas = [] if llamadas is None else llamadas
    rc = instalar_kit(
        kit or _kit_si_falta(tmp_path),
        _deploy(tmp_path),
        d,
        modo,
        out.append,
        lambda cmd: llamadas.append(cmd) or 0,
        lambda: datetime(2026, 11, 17, 12, 0, 0),
    )
    return rc, out


def _kit_si_falta(tmp_path):
    kit = tmp_path / "kit"
    return kit if kit.exists() else _kit(tmp_path)


def _escribir(p: Path, data: dict, modo=0o640):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data), encoding="utf-8")
    os.chmod(p, modo)


def test_fusion_conserva_ajenos_y_orden(tmp_path):
    base = _settings_base(tmp_path)
    orig = copy.deepcopy(base)
    nuevo = fusionar_hooks(base, hooks_deseados(tmp_path / "h"))
    assert base == orig
    for ev, grupos in nuevo["hooks"].items():
        marca = [
            g
            for g in grupos
            if any(MARCA_HOOK in h.get("command", "") for h in g["hooks"])
        ]
        assert len(marca) <= 1
        ajenos_antes = [
            g
            for g in orig["hooks"].get(ev, [])
            if g not in marca and "/andokit-" not in json.dumps(g)
        ]
        assert [g for g in grupos if g not in marca] == ajenos_antes
    assert len(nuevo["hooks"]["Stop"]) == 2
    assert nuevo["hooks"]["Stop"][-1] == hooks_deseados(tmp_path / "h")["Stop"][0]
    assert nuevo["hooks"]["PostToolUse"] == [ACMEKIT]
    assert {k: v for k, v in nuevo.items() if k != "hooks"} == {
        k: v for k, v in orig.items() if k != "hooks"
    }


def test_instalar_respaldo_y_permisos(entorno, tmp_path):
    kit, _, _, d = entorno
    _escribir(d.settings, _settings_base(d.hooks))
    sha0 = _sha(d.settings)
    rc, _ = _correr_kit(tmp_path, d)
    assert rc == 0
    assert oct(d.settings.stat().st_mode & 0o777) == "0o640"
    respaldos = list((d.state / "backup").glob("*/settings/settings.json"))
    assert len(respaldos) == 1 and _sha(respaldos[0]) == sha0


def test_idempotente(entorno, tmp_path):
    _, _, _, d = entorno
    _escribir(d.settings, _settings_base(d.hooks))
    _correr_kit(tmp_path, d)
    sha1 = _sha(d.settings)
    n = len(list((d.state / "backup").glob("*/settings/*")))
    _correr_kit(tmp_path, d)
    assert _sha(d.settings) == sha1
    assert len(list((d.state / "backup").glob("*/settings/*"))) == n


def _linea(out, ruta):
    return next(ln for ln in out if str(ruta) in ln and "hooks" in ln)


def test_check_estados(entorno, tmp_path):
    _, _, _, d = entorno
    _escribir(d.settings, {"env": {}})
    rc, out = _correr_kit(tmp_path, d, "check")
    assert rc == 1 and _linea(out, d.settings).startswith("FALTA")
    _escribir(d.settings, _settings_base(d.hooks))
    rc, out = _correr_kit(tmp_path, d, "check")
    assert rc == 1 and _linea(out, d.settings).startswith("DISTINTA")
    _correr_kit(tmp_path, d)
    rc, out = _correr_kit(tmp_path, d, "check")
    assert (
        rc == 0 and _linea(out, d.settings).startswith("OK") and out[-1] == "sin drift"
    )
    s = json.loads(d.settings.read_text(encoding="utf-8"))
    s["hooks"]["Stop"][-1]["hooks"][0]["timeout"] = 3
    _escribir(d.settings, s)
    rc, out = _correr_kit(tmp_path, d, "check")
    assert (
        rc == 1
        and _linea(out, d.settings).startswith("DISTINTA")
        and out[-1] == "hay drift"
    )
    _correr_kit(tmp_path, d)
    s = json.loads(d.settings.read_text(encoding="utf-8"))
    assert s["hooks"]["Stop"][-1]["hooks"][0]["timeout"] == 10


def test_settings_inexistente_se_crea(entorno, tmp_path):
    _, _, _, d = entorno
    rc, _ = _correr_kit(tmp_path, d)
    s = json.loads(d.settings.read_text(encoding="utf-8"))
    assert rc == 0 and len(s["hooks"]) == 3


def test_settings_invalido_no_se_toca(entorno, tmp_path):
    _, _, _, d = entorno
    d.settings.parent.mkdir(parents=True)
    d.settings.write_text("{no es json", encoding="utf-8")
    sha0 = _sha(d.settings)
    rc, out = _correr_kit(tmp_path, d)
    assert rc == 1 and any("FAILED" in ln for ln in out) and _sha(d.settings) == sha0


def test_dir_no_escribible(entorno, tmp_path):
    _, _, _, d = entorno
    _escribir(d.settings, {"env": {}})
    os.chmod(d.settings.parent, 0o500)
    try:
        rep = ki.Reporte()
        escribir_settings(
            d.settings, {"env": {}, "x": 1}, d.state / "backup" / "t", rep
        )
    finally:
        os.chmod(d.settings.parent, 0o700)
    assert rep.fallo
    assert sorted(p.name for p in d.settings.parent.iterdir()) == ["settings.json"]


def test_settings_symlink_sigue_siendo_link(entorno, tmp_path):
    _, _, _, d = entorno
    real = tmp_path / "dotfiles" / "settings.json"
    _escribir(real, {"env": {}})
    d.settings.parent.mkdir(parents=True, exist_ok=True)
    os.symlink(real, d.settings)
    _correr_kit(tmp_path, d)
    assert d.settings.is_symlink()
    assert "hooks" in json.loads(real.read_text(encoding="utf-8"))


def test_no_pisa_si_cambio(entorno, monkeypatch):
    _, _, _, d = entorno
    _escribir(d.settings, {"env": {}})
    original = ki._sha256
    llamadas = []

    def sha_y_tercero(p):
        llamadas.append(p)
        if len(llamadas) == 2:
            p.write_text('{"tercero": true}', encoding="utf-8")
        return original(p)

    monkeypatch.setattr(ki, "_sha256", sha_y_tercero)
    rep = ki.Reporte()
    escribir_settings(d.settings, {"env": {}, "x": 1}, d.state / "backup" / "t", rep)
    assert rep.fallo and any("FAILED" in ln for ln in rep.lineas)
    assert json.loads(d.settings.read_text(encoding="utf-8")) == {"tercero": True}


def test_migracion_settings_identico(entorno, tmp_path):
    _, _, _, d = entorno
    s = fusionar_statusline(
        fusionar_hooks(_settings_base(d.hooks), hooks_deseados(d.hooks)), d.bin
    )
    _escribir(d.settings, s)
    sha0 = _sha(d.settings)
    _correr_kit(tmp_path, d)
    assert _sha(d.settings) == sha0
    assert not list((d.state / "backup").glob("*/settings"))


def test_statusline_solo_si_falta(entorno, tmp_path):
    _, _, home, d = entorno
    assert fusionar_statusline({}, Path.home() / ".local" / "bin")["statusLine"] == {
        "type": "command",
        "command": "$HOME/.local/bin/andokit-statusline",
    }
    assert (
        fusionar_statusline({}, Path("/x/bin"))["statusLine"]["command"]
        == "/x/bin/andokit-statusline"
    )
    ajeno = {"statusLine": {"type": "command", "command": "/x/otro"}}
    assert fusionar_statusline(ajeno, d.bin) == ajeno
    _escribir(d.settings, ajeno)
    _correr_kit(tmp_path, d)
    _, out = _correr_kit(tmp_path, d, "check")
    assert (
        json.loads(d.settings.read_text(encoding="utf-8"))["statusLine"]
        == ajeno["statusLine"]
    )
    assert any(ln.startswith("INFO") and "statusLine" in ln for ln in out)


def test_units_copiadas_y_reload(entorno, tmp_path):
    _, _, _, d = entorno
    llamadas: list = []
    _correr_kit(tmp_path, d, llamadas=llamadas)
    _correr_kit(tmp_path, d, llamadas=llamadas)
    assert llamadas == [["systemctl", "--user", "daemon-reload"]]
    for u in UNITS:
        assert (d.systemd / u).read_bytes() == (tmp_path / "deploy" / u).read_bytes()
    (d.systemd / UNITS[0]).write_text("cambiada\n", encoding="utf-8")
    rc, out = _correr_kit(tmp_path, d, "check")
    assert rc == 1 and any(ln.startswith("DISTINTA") and UNITS[0] in ln for ln in out)


def test_units_sin_reload(tmp_path):
    kit = _kit(tmp_path)
    d = destinos(
        {"ANDOKIT_NO_CONFIG_LOCAL": "1", "ANDOKIT_NO_RELOAD": "1"},
        tmp_path / "home",
        kit,
    )
    llamadas: list = []
    _correr_kit(tmp_path, d, kit=kit, llamadas=llamadas)
    assert llamadas == []


def test_ganchos_linkeados_funcionan(tmp_path):
    d = destinos(
        {"ANDOKIT_NO_CONFIG_LOCAL": "1", "ANDOKIT_NO_RELOAD": "1"},
        tmp_path / "home",
        KIT_DIR,
    )
    rc, _ = _correr_kit(tmp_path, d, kit=KIT_DIR)
    assert rc == 0
    r = subprocess.run(
        [str(d.hooks / "andokit-sin-askuser.sh")],
        input='{"tool_name":"AskUserQuestion"}',
        capture_output=True,
        text=True,
        timeout=10,
    )
    assert '"deny"' in r.stdout


def test_reload_fallido_es_aviso(entorno, tmp_path):
    _, _, _, d = entorno
    out: list[str] = []
    rc = instalar_kit(
        _kit_si_falta(tmp_path),
        _deploy(tmp_path),
        d,
        "instalar",
        out.append,
        lambda cmd: 1,
        lambda: datetime(2026, 11, 17, 12, 0, 0),
    )
    assert rc == 0
    assert any(ln.startswith("AVISO") and "daemon-reload" in ln for ln in out)


def test_sin_units_no_copia_ni_recarga(entorno, tmp_path):
    _, _, _, d = entorno
    llamadas: list = []
    out: list[str] = []
    rc = instalar_kit(
        _kit_si_falta(tmp_path),
        _deploy(tmp_path),
        d,
        "instalar",
        out.append,
        lambda cmd: llamadas.append(cmd) or 0,
        lambda: datetime(2026, 11, 17, 12, 0, 0),
        units=False,
    )
    assert rc == 0 and llamadas == [] and not d.systemd.exists()


# ---------- navegador de Colmena: servicio y host nativo de Claude in Chrome ----------

HOST_NATIVO = "com.anthropic.claude_code_browser_extension.json"


def _entorno_navegador(tmp_path, con_host=True):
    kit = _kit(tmp_path)
    (kit / "servicios").mkdir()
    (kit / "servicios" / "colmena-chrome.service").write_text("[Unit]\nDescription=chrome\n", encoding="utf-8")
    home = tmp_path / "home"
    host = home / ".config" / "google-chrome" / "NativeMessagingHosts" / HOST_NATIVO
    if con_host:
        host.parent.mkdir(parents=True)
        host.write_text('{"name": "com.anthropic.claude_code_browser_extension"}\n', encoding="utf-8")
    d = destinos({"ANDOKIT_NO_CONFIG_LOCAL": "1"}, home, kit)
    return kit, home, d, host


def test_destinos_del_navegador_por_defecto_y_por_env(tmp_path):
    home = tmp_path / "home"
    d = destinos({"ANDOKIT_NO_CONFIG_LOCAL": "1"}, home, tmp_path / "kit")
    assert d.chrome_perfil == home / ".local" / "share" / "colmena" / "chrome"
    assert d.chrome_host == home / ".config" / "google-chrome" / "NativeMessagingHosts" / HOST_NATIVO
    d2 = destinos({"ANDOKIT_NO_CONFIG_LOCAL": "1", "ANDOKIT_CHROME_PERFIL": str(tmp_path / "p"),
                   "ANDOKIT_CHROME_HOST": str(tmp_path / "h.json")}, home, tmp_path / "kit")
    assert d2.chrome_perfil == tmp_path / "p" and d2.chrome_host == tmp_path / "h.json"


def test_servicio_del_navegador_se_copia_sin_habilitar(tmp_path):
    kit, _, d, host = _entorno_navegador(tmp_path)
    llamadas: list = []
    rc, out = _correr_kit(tmp_path, d, kit=kit, llamadas=llamadas)
    assert rc == 0
    unit = d.systemd / "colmena-chrome.service"
    assert unit.read_bytes() == (kit / "servicios" / "colmena-chrome.service").read_bytes()
    # Solo daemon-reload: nunca enable ni start.
    assert llamadas == [["systemctl", "--user", "daemon-reload"]]
    copiado = d.chrome_perfil / "NativeMessagingHosts" / HOST_NATIVO
    assert copiado.read_bytes() == host.read_bytes()
    rc, out = _correr_kit(tmp_path, d, "check", kit=kit)
    assert rc == 0, out


def test_servicio_del_navegador_drift_y_ensayo(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path)
    _correr_kit(tmp_path, d, "ensayo", kit=kit)
    assert not (d.systemd / "colmena-chrome.service").exists()
    assert not (d.chrome_perfil / "NativeMessagingHosts").exists()
    rc, out = _correr_kit(tmp_path, d, "check", kit=kit)
    assert rc == 1
    assert any(ln.startswith("FALTA") and "colmena-chrome.service" in ln for ln in out)
    assert any(ln.startswith("FALTA") and HOST_NATIVO in ln for ln in out)


def test_host_nativo_ausente_es_info_no_falla(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path, con_host=False)
    rc, out = _correr_kit(tmp_path, d, kit=kit)
    assert rc == 0
    assert any(ln.startswith("INFO") and "Claude in Chrome" in ln for ln in out)
    assert not (d.chrome_perfil / "NativeMessagingHosts" / HOST_NATIVO).exists()
    rc, out = _correr_kit(tmp_path, d, "check", kit=kit)
    assert rc == 0, out


def test_host_nativo_distinto_se_actualiza(tmp_path):
    kit, _, d, host = _entorno_navegador(tmp_path)
    viejo = d.chrome_perfil / "NativeMessagingHosts" / HOST_NATIVO
    viejo.parent.mkdir(parents=True)
    viejo.write_text("viejo\n", encoding="utf-8")
    rc, out = _correr_kit(tmp_path, d, "check", kit=kit)
    assert rc == 1 and any(ln.startswith("DISTINTA") and HOST_NATIVO in ln for ln in out)
    _correr_kit(tmp_path, d, kit=kit)
    assert viejo.read_bytes() == host.read_bytes()


def test_sin_units_no_toca_el_navegador(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path)
    rc = instalar_kit(kit, _deploy(tmp_path), d, "instalar", lambda s: None, lambda c: 0,
                      lambda: datetime(2026, 11, 17, 12, 0, 0), units=False)
    assert rc == 0 and not d.systemd.exists() and not d.chrome_perfil.exists()


def test_servicio_real_del_kit_es_seguro():
    texto = (KIT_DIR / "servicios" / "colmena-chrome.service").read_text(encoding="utf-8")
    assert "--remote-debugging-address=127.0.0.1" in texto
    assert "--remote-debugging-port=9333" in texto
    assert "--user-data-dir=%h/.local/share/colmena/chrome" in texto
    assert "0.0.0.0" not in texto and "--remote-allow-origins=*" not in texto
    assert "[Install]" not in texto


def test_perfil_de_chrome_queda_0700(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path)
    d.chrome_perfil.mkdir(parents=True)
    d.chrome_perfil.chmod(0o755)
    rc, out = _correr_kit(tmp_path, d, kit=kit)
    assert rc == 0, out
    assert (d.chrome_perfil.stat().st_mode & 0o777) == 0o700
    assert ((d.chrome_perfil / "NativeMessagingHosts").stat().st_mode & 0o777) == 0o700


def test_perfil_de_chrome_0700_aunque_falte_el_host_nativo(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path, con_host=False)
    d.chrome_perfil.mkdir(parents=True)
    d.chrome_perfil.chmod(0o755)
    rc, out = _correr_kit(tmp_path, d, kit=kit)
    assert rc == 0, out
    assert (d.chrome_perfil.stat().st_mode & 0o777) == 0o700


def test_perfil_de_chrome_enlace_simbolico_avisa_y_no_toca_el_destino(tmp_path):
    kit, _, d, _ = _entorno_navegador(tmp_path)
    real = tmp_path / "otro"
    real.mkdir()
    real.chmod(0o755)
    d.chrome_perfil.parent.mkdir(parents=True)
    d.chrome_perfil.symlink_to(real)
    rc, out = _correr_kit(tmp_path, d, kit=kit)
    assert rc == 0, out
    assert any(ln.startswith("AVISO") and "enlace simbólico" in ln for ln in out)
    assert (real.stat().st_mode & 0o777) == 0o755


def _kit_con_reglas(kit: Path) -> None:
    for rel in ("reglas/colmena/x.md", "reglas/copiloto/c.md", "reglas/guia/g.md"):
        p = kit / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("x\n", encoding="utf-8")


def test_reglas_colmena_no_van_a_rules(entorno):
    kit, _, _, d = entorno
    _kit_con_reglas(kit)
    assert not [i for i in items_kit(kit, d) if i.origen.parent.name == "colmena"]
    _instalar(kit, d)
    assert not os.path.lexists(d.rules / "x.md")


def test_copiloto_y_guia_no_van_a_rules(entorno):
    kit, _, _, d = entorno
    _kit_con_reglas(kit)
    _instalar(kit, d)
    assert not os.path.lexists(d.rules / "c.md")
    assert not os.path.lexists(d.rules / "g.md")


def test_reglas_trabajo_van_a_rules(entorno):
    kit, _, _, d = entorno
    _instalar(kit, d)
    assert os.readlink(d.rules / "estado-sesion.md") == str(
        kit / "reglas/trabajo/estado-sesion.md"
    )


def test_enlace_viejo_de_colmena_se_borra_al_instalar(entorno):
    kit, _, _, d = entorno
    _kit_con_reglas(kit)
    d.rules.mkdir(parents=True)
    os.symlink(kit / "reglas/colmena/x.md", d.rules / "x.md")
    _instalar(kit, d)
    assert not os.path.lexists(d.rules / "x.md")


def test_hooks_deseados_incluye_session_start_del_kit(tmp_path):
    grupos = hooks_deseados(tmp_path / "h")["SessionStart"]
    assert grupos == [
        {
            "hooks": [
                {
                    "type": "command",
                    "command": f"{tmp_path / 'h'}/andokit-reglas-colmena.sh",
                    "timeout": 5,
                }
            ]
        }
    ]
    assert "matcher" not in grupos[0]


def test_fusionar_reemplaza_session_start_del_kit_sin_tocar_ajenos(tmp_path):
    ajeno = {"hooks": [{"type": "command", "command": "/otro/mio.sh"}]}
    viejo = {"hooks": [{"type": "command", "command": "/x/andokit-reglas-colmena.sh"}]}
    base = {"hooks": {"SessionStart": [ajeno, viejo]}}
    deseados = hooks_deseados(tmp_path / "h")
    nuevo = fusionar_hooks(base, deseados)
    assert nuevo["hooks"]["SessionStart"] == [ajeno, deseados["SessionStart"][0]]
    otra = fusionar_hooks(nuevo, deseados)
    assert otra == nuevo
