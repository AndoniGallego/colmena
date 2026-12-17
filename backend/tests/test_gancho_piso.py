"""Entrada sincrónica del piso: PreToolUse de Bash que contesta `ask` y falla cerrado."""
import io
import json
import shlex
import subprocess
from pathlib import Path

from orquestador.ganchos import colmena_gancho as g
from orquestador.ganchos import definiciones as d

ENV = {"COLMENA_GANCHO_ORIGEN": "settings", "COLMENA_GANCHO_MODO": "piso", "COLMENA_SESION": "g-1"}


def correr(entrada, env=ENV, conectar=None):
    out = io.StringIO()
    raw = entrada if isinstance(entrada, str) else json.dumps(entrada)
    llamado = []

    def conectar_falso(*a):
        llamado.append(a)
        raise AssertionError("el piso no toca el socket")

    g.main(stdin=io.StringIO(raw), stdout=out, environ=env, conectar=conectar or conectar_falso, salir=lambda c: None)
    return out.getvalue(), llamado


def pre(cmd, tool="Bash", **extra):
    return {"hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": {"command": cmd}, "permission_mode": "auto", **extra}


def decision(salida):
    hso = json.loads(salida)["hookSpecificOutput"]
    assert hso["hookEventName"] == "PreToolUse"
    return hso["permissionDecision"], hso.get("permissionDecisionReason", "")


def test_git_push_pregunta_con_motivo():
    salida, socket = correr(pre("git -C x push origin main"))
    dec, motivo = decision(salida)
    assert dec == "ask" and "git push" in motivo and "Colmena" in motivo
    assert socket == []


def test_comando_comun_no_dice_nada():
    assert correr(pre("git status")) == ("", [])


def test_otra_herramienta_no_dice_nada():
    assert correr({"hook_event_name": "PreToolUse", "tool_name": "Edit", "tool_input": {"file_path": "/etc/x"}})[0] == ""


def test_otro_evento_no_dice_nada():
    assert correr({**pre("git push"), "hook_event_name": "PostToolUse"})[0] == ""


def test_json_roto_pregunta():
    assert decision(correr("{no es json")[0])[0] == "ask"


def test_excepcion_interna_pregunta(monkeypatch):
    def rompe(*a, **k):
        raise RuntimeError("x")

    monkeypatch.setattr(g, "_cargar_piso", rompe)
    assert decision(correr(pre("git status"))[0])[0] == "ask"


def test_vale_tambien_fuera_de_obreras_y_sin_origen_global():
    # El piso no depende de los filtros de telemetría (obrera de fondo, origen global con sesión).
    env = {**ENV, "COLMENA_OBRERA_FONDO": "1", "COLMENA_GANCHO_ORIGEN": "global"}
    assert decision(correr(pre("git push"), env)[0])[0] == "ask"


def test_definiciones_suma_el_piso_solo_en_settings_del_guardian():
    defs = d.definiciones_hooks(d.SCRIPT, espera=120, origen="settings")
    bloques = defs["PreToolUse"]
    piso = [b for b in bloques if b.get("matcher") == "Bash|Monitor|Write|Edit|MultiEdit|NotebookEdit"]
    assert len(piso) == 1
    (h,) = piso[0]["hooks"]
    assert "async" not in h and h["timeout"] == d.TIMEOUT_PISO
    assert "COLMENA_GANCHO_MODO=piso" in h["command"]
    assert not h["command"].rstrip().endswith("|| true")
    assert d.es_de_colmena(h["command"])
    glob = d.definiciones_hooks(d.SCRIPT, espera=120)
    assert all("piso" not in h["command"] for b in glob["PreToolUse"] for h in b["hooks"])


def test_comando_del_piso_pregunta_si_python_no_arranca():
    cmd = d.comando(Path("/no/existe.py"), origen="settings", modo="piso")
    r = subprocess.run(["sh", "-c", cmd], input=b"{}", capture_output=True)
    assert r.returncode == 0
    assert decision(r.stdout.decode())[0] == "ask"


def test_comando_del_piso_real_contesta_ask():
    cmd = d.comando(d.SCRIPT, origen="settings", modo="piso")
    r = subprocess.run(["sh", "-c", cmd], input=json.dumps(pre("git push")).encode(), capture_output=True, timeout=20)
    assert r.returncode == 0
    assert decision(r.stdout.decode())[0] == "ask"
    r2 = subprocess.run(["sh", "-c", cmd], input=json.dumps(pre("ls")).encode(), capture_output=True, timeout=20)
    assert r2.returncode == 0 and r2.stdout == b""


def test_es_de_colmena_no_acepta_otra_cola():
    cmd = d.comando(d.SCRIPT, origen="settings", modo="piso")
    tokens = shlex.split(cmd)
    assert d.es_de_colmena(cmd)
    otro = " ".join(shlex.quote(t) for t in tokens[: tokens.index("||")]) + " || echo hola"
    assert not d.es_de_colmena(otro)


def test_stdin_ilegible_pregunta():
    class Roto(io.StringIO):
        def read(self, *a):
            raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "inválido")

    out = io.StringIO()
    g.main(stdin=Roto(), stdout=out, environ=ENV, conectar=lambda *a: None, salir=lambda c: None)
    assert decision(out.getvalue())[0] == "ask"


def test_bytes_invalidos_reales_preguntan():
    cmd = d.comando(d.SCRIPT, origen="settings", modo="piso")
    r = subprocess.run(["sh", "-c", cmd], input=b'{"hook_event_name":"PreToolUse","x":"\xff"}', capture_output=True, timeout=20)
    assert r.returncode == 0 and decision(r.stdout.decode())[0] == "ask"


def test_monitor_tambien_va_por_el_piso_en_las_definiciones():
    defs = d.definiciones_hooks(d.SCRIPT, espera=120, origen="settings")
    (piso,) = [b for b in defs["PreToolUse"] if "COLMENA_GANCHO_MODO=piso" in b["hooks"][0]["command"]]
    assert piso["matcher"] == "Bash|Monitor|Write|Edit|MultiEdit|NotebookEdit"


def test_escribir_un_hook_de_git_pregunta():
    entrada = {"hook_event_name": "PreToolUse", "tool_name": "Write", "tool_input": {"file_path": "/r/.git/hooks/pre-push", "content": "x"}}
    assert decision(correr(entrada)[0])[0] == "ask"
