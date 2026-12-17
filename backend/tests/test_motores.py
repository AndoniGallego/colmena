import pytest

from orquestador.cursor_runner import argv_cursor
from orquestador.motores import (IAS, argv_obrera, argv_revisor, argv_texto, buscar, env_obrera, logueada, motor,
                                 nombre_obrera, resumen_final, texto_de)


def test_argv_por_motor_exactos(tmp_path):
    assert argv_obrera("cursor", "/b/cursor-agent", "/r", "", tmp_path) == argv_cursor("/b/cursor-agent", "/r")
    assert argv_revisor("cursor", "/b/cursor-agent", "/r", "", tmp_path)[-2:] == ["--mode", "ask"]
    assert argv_obrera("codex", "/b/codex", "/r", "gpt-x", tmp_path) == [
        "/b/codex", "exec", "-c", "mcp_servers={}", "--sandbox", "workspace-write", "--cd", "/r", "--json",
        "--output-last-message", str(tmp_path / "ultimo.txt"), "--model", "gpt-x", "-"]
    assert "read-only" in argv_revisor("codex", "/b/codex", "/r", "", tmp_path)
    assert argv_obrera("claude", "/b/claude", "/r", "", tmp_path)[:2] == ["/b/claude", "-p"]
    assert "acceptEdits" in argv_obrera("claude", "/b/claude", "/r", "", tmp_path)


def test_texto_codex_y_gemini(tmp_path):
    assert argv_texto("codex", "/b/codex", "", tmp_path / "s.txt") == [
        "/b/codex", "exec", "-c", "mcp_servers={}", "--sandbox", "read-only", "--skip-git-repo-check",
        "--output-last-message", str(tmp_path / "s.txt"), "-"]
    g = argv_texto("gemini", "/b/gemini", "m1", tmp_path / "s.txt")
    assert g[:5] == ["/b/gemini", "--approval-mode", "default", "--output-format", "json"]
    assert g[g.index("--allowed-mcp-server-names") + 1] == "__ninguno__"
    assert g[g.index("--extensions") + 1] == "none"
    assert "--model" in g and g[-2] == "--prompt"
    for ia in ("cursor", "claude"):
        with pytest.raises(ValueError):
            argv_texto(ia, "/b/x", "", tmp_path / "s.txt")


def _sin_mcp(ia, argv):
    if ia == "codex":
        i = argv.index("-c")
        return argv[i + 1] == "mcp_servers={}" and argv[:2] == ["/b/codex", "exec"]
    return (argv[argv.index("--allowed-mcp-server-names") + 1] == "__ninguno__"
            and argv[argv.index("--extensions") + 1] == "none")


def test_revisor_y_obrera_de_codex_y_gemini_sin_mcp(tmp_path):
    assert _sin_mcp("codex", argv_revisor("codex", "/b/codex", "/r", "", tmp_path))
    assert _sin_mcp("codex", argv_obrera("codex", "/b/codex", "/r", "", tmp_path))
    con = argv_obrera("codex", "/b/codex", "/r", "", tmp_path, {"compacta": 50})
    assert _sin_mcp("codex", con) and "model_auto_compact_token_limit=500000" in con
    assert _sin_mcp("gemini", argv_revisor("gemini", "/b/gemini", "/r", "", tmp_path))


def test_gemini_sin_aislamiento_no_arma_obrera(tmp_path):
    assert motor("gemini").aislamiento is False
    with pytest.raises(ValueError):
        argv_obrera("gemini", "/b/gemini", "/r", "", tmp_path)


def test_claude_no_tiene_revisor_de_fondo(tmp_path):
    with pytest.raises(ValueError):
        argv_revisor("claude", "/b/claude", "/r", "", tmp_path)


def test_motor_desconocido():
    with pytest.raises(KeyError):
        motor("nada")


@pytest.mark.parametrize("ia", IAS)
@pytest.mark.parametrize("modelo", ["--yolo", "x y", "-c"])
def test_modelo_raro_no_entra_en_ningun_argv(ia, modelo, tmp_path):
    for armar in (argv_obrera, argv_revisor):
        with pytest.raises(ValueError):
            armar(ia, "/b/x", "/r", modelo, tmp_path)


@pytest.mark.parametrize("ia", IAS)
def test_ningun_argv_trae_flags_prohibidos(ia, tmp_path):
    for armar in (argv_obrera, argv_revisor):
        try:
            argv = armar(ia, "/b/x", "/r", "m1", tmp_path)
        except ValueError:
            continue
        # El único `-c` permitido es el de Colmena que corta los MCP.
        if ia == "codex":
            assert argv[2:4] == ["-c", "mcp_servers={}"] and argv.count("-c") == 1
            argv = argv[:2] + argv[4:]
        assert not (motor(ia).prohibidos & set(argv))


def test_buscar_en_path_y_en_local_bin(tmp_path):
    assert buscar("codex", which=lambda n: f"/usr/bin/{n}" if n == "codex" else None, home=tmp_path) == "/usr/bin/codex"
    assert buscar("codex", which=lambda n: None, home=tmp_path) is None
    (tmp_path / ".local" / "bin").mkdir(parents=True)
    (tmp_path / ".local" / "bin" / "codex").write_text("x")
    (tmp_path / ".local" / "bin" / "codex").chmod(0o755)
    assert buscar("codex", which=lambda n: None, home=tmp_path) == str(tmp_path / ".local" / "bin" / "codex")


def test_buscar_en_local_bin_exige_archivo_ejecutable(tmp_path):
    local = tmp_path / ".local" / "bin"
    local.mkdir(parents=True)
    (local / "codex").write_text("x")
    (local / "codex").chmod(0o644)
    assert buscar("codex", which=lambda n: None, home=tmp_path) is None
    (local / "gemini").mkdir()
    assert buscar("gemini", which=lambda n: None, home=tmp_path) is None


def test_logueada_solo_mira_si_existe(tmp_path, monkeypatch):
    monkeypatch.setattr("builtins.open", lambda *a, **k: (_ for _ in ()).throw(AssertionError("abrió")))
    assert logueada("codex", home=tmp_path) is False
    (tmp_path / ".codex").mkdir()
    (tmp_path / ".codex" / "auth.json").write_text("x")
    assert logueada("codex", home=tmp_path) is True
    assert logueada("gemini", home=tmp_path) is False
    assert logueada("cursor", home=tmp_path) is None
    assert logueada("claude", home=tmp_path) is None


def test_resumen_y_texto_por_motor(tmp_path):
    (tmp_path / "ultimo.txt").write_text("listo")
    assert resumen_final("codex", "", tmp_path) == "listo"
    assert resumen_final("claude", '{"type":"result","result":"hecho"}\n', tmp_path) == "hecho"
    assert resumen_final("cursor", '{"type":"result","result":"a"}\nbasura\n{"type":"result","result":"b"}', tmp_path) == "b"
    assert resumen_final("codex", "", tmp_path / "otra") == ""
    assert texto_de("gemini", 0, b'{"response":"hola"}', tmp_path / "x") == "hola"
    assert texto_de("gemini", 1, b'{"response":"hola"}', tmp_path / "x") is None
    assert texto_de("gemini", 0, b"no json", tmp_path / "x") is None
    (tmp_path / "t.txt").write_text("texto")
    assert texto_de("codex", 0, b"", tmp_path / "t.txt") == "texto"
    assert texto_de("codex", 2, b"", tmp_path / "t.txt") is None


def test_env_obrera_claude_corta_los_ganchos(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "s")
    assert env_obrera("claude")["COLMENA_OBRERA_FONDO"] == "1"
    assert "COLMENA_OBRERA_FONDO" not in env_obrera("codex")
    assert "OPENAI_API_KEY" not in env_obrera("codex")


def test_nombres_visibles():
    assert [nombre_obrera(i) for i in ("cursor", "codex", "gemini", "claude")] == [
        "abeja Cursor", "abeja Codex", "abeja Gemini", "abeja Claude (de fondo)"]


def _settings(argv):
    import json
    assert argv.count("--settings") == 1
    return json.loads(argv[argv.index("--settings") + 1])


def test_contexto_claude_env_y_argv_con_ventana_de_1m():
    from orquestador.motores import contexto_claude
    env, argv = contexto_claude(40, 60, "opus")
    assert env == {"COLMENA_CTX_SAVE_PCT": "40", "COLMENA_CTX_WARN_PCT": "60"}
    assert argv[0] == "--settings" and _settings(argv) == {"env": env, "autoCompactWindow": 600_000}


def test_contexto_claude_modelo_no_reconocido_usa_200k():
    from orquestador.motores import contexto_claude
    assert _settings(contexto_claude(40, 60, "desconocido")[1])["autoCompactWindow"] == 120_000
    assert _settings(contexto_claude(40, 60, "opus")[1])["autoCompactWindow"] == 600_000


def test_contexto_claude_sin_modelo_resuelve_entorno_settings_y_opus_por_defecto(tmp_path, monkeypatch):
    import json
    from orquestador.motores import contexto_claude

    def ventana(*a, **k):
        return _settings(contexto_claude(40, 60, *a, **k)[1])["autoCompactWindow"]

    assert ventana("") == 600_000 and ventana() == 600_000  # HOME aislado sin settings: opus
    assert ventana("", entorno={"ANTHROPIC_MODEL": "claude-haiku-4-5"}) == 120_000
    casa = tmp_path / "home"
    (casa / ".claude").mkdir(parents=True)
    monkeypatch.setenv("HOME", str(casa))
    (casa / ".claude" / "settings.json").write_text(json.dumps({"model": "sonnet"}))
    assert ventana("") == 120_000
    assert ventana("", entorno={"ANTHROPIC_MODEL": "opus"}) == 600_000
    assert ventana("opus", entorno={"ANTHROPIC_MODEL": "sonnet"}) == 600_000


def test_contexto_claude_sonnet_sin_1m_usa_ventana_de_200k():
    from orquestador.motores import contexto_claude
    assert _settings(contexto_claude(40, 60, "sonnet")[1])["autoCompactWindow"] == 120_000
    assert _settings(contexto_claude(40, 60, "claude-sonnet-4-6[1m]")[1])["autoCompactWindow"] == 600_000
    assert _settings(contexto_claude(40, 60, "claude-modelo-nuevo")[1])["autoCompactWindow"] == 120_000


def test_contexto_claude_haiku_usa_ventana_de_200k():
    from orquestador.motores import contexto_claude
    assert _settings(contexto_claude(40, 60, "haiku")[1])["autoCompactWindow"] == 120_000
    assert _settings(contexto_claude(None, 50, "claude-haiku-4-5")[1])["autoCompactWindow"] == 100_000


def test_contexto_claude_solo_lo_presente_y_vacio_no_pasa_nada():
    from orquestador.motores import contexto_claude
    assert contexto_claude(None, None, "") == ({}, [])
    env, argv = contexto_claude(30, None, "")
    assert env == {"COLMENA_CTX_SAVE_PCT": "30"} and _settings(argv) == {"env": {"COLMENA_CTX_SAVE_PCT": "30"}}
    env, argv = contexto_claude(None, 80, "")
    assert env == {"COLMENA_CTX_WARN_PCT": "80"}
    assert _settings(argv) == {"env": {"COLMENA_CTX_WARN_PCT": "80"}, "autoCompactWindow": 800_000}


@pytest.mark.parametrize("avisa,compacta", [(9, None), (None, 91), ("40", 60), (True, 60), (40.0, 60), (60, 60), (70, 60)])
def test_contexto_claude_rechaza_valores_que_no_son_enteros_validos(avisa, compacta):
    from orquestador.motores import contexto_claude
    with pytest.raises(ValueError):
        contexto_claude(avisa, compacta, "")


def test_contexto_codex():
    from orquestador.motores import contexto_codex
    assert contexto_codex(50) == ["-c", "model_auto_compact_token_limit=500000"]
    assert contexto_codex(None) == []
    for malo in (5, 95, "50", True, 50.0):
        with pytest.raises(ValueError):
            contexto_codex(malo)


def test_obrera_claude_fusiona_settings_en_un_solo_json(tmp_path):
    from orquestador.motores import SANDBOX_CLAUDE
    import json
    argv = argv_obrera("claude", "/b/claude", "/r", "haiku", tmp_path, {"avisa": 40, "compacta": 60})
    assert _settings(argv) == {**json.loads(SANDBOX_CLAUDE), "autoCompactWindow": 120_000,
                               "env": {"COLMENA_CTX_SAVE_PCT": "40", "COLMENA_CTX_WARN_PCT": "60"}}
    assert argv[-2:] == ["--model", "haiku"]
    assert _settings(argv_obrera("claude", "/b/claude", "/r", "", tmp_path)) == json.loads(SANDBOX_CLAUDE)
    assert _settings(argv_obrera("claude", "/b/claude", "/r", "", tmp_path, {})) == json.loads(SANDBOX_CLAUDE)
    assert _settings(argv_obrera("claude", "/b/claude", "/r", "", tmp_path, {"avisa": 40, "compacta": None})) == \
        {**json.loads(SANDBOX_CLAUDE), "env": {"COLMENA_CTX_SAVE_PCT": "40"}}
    vacio = _settings(argv_obrera("claude", "/b/claude", "/r", "", tmp_path, {"avisa": None, "compacta": None}))
    assert "env" not in vacio and "autoCompactWindow" not in vacio


def test_obrera_codex_suma_el_limite_y_cursor_lo_ignora(tmp_path):
    base = argv_obrera("codex", "/b/codex", "/r", "", tmp_path)
    con = argv_obrera("codex", "/b/codex", "/r", "", tmp_path, {"compacta": 50})
    assert "model_auto_compact_token_limit=500000" not in base and con[:2] == ["/b/codex", "exec"]
    assert con[con.index("model_auto_compact_token_limit=500000") - 1] == "-c" and con[-1] == "-"
    assert argv_obrera("cursor", "/b/cursor-agent", "/r", "", tmp_path, {"compacta": 50}) == \
        argv_obrera("cursor", "/b/cursor-agent", "/r", "", tmp_path)


def test_env_obrera_con_contexto_solo_para_claude():
    env = env_obrera("claude", {"avisa": 40, "compacta": 60})
    assert env["COLMENA_CTX_SAVE_PCT"] == "40" and env["COLMENA_CTX_WARN_PCT"] == "60"
    assert env["COLMENA_OBRERA_FONDO"] == "1"
    assert not [k for k in env_obrera("claude") if k.startswith("COLMENA_CTX_")]
    for ia in ("codex", "cursor"):
        assert not [k for k in env_obrera(ia, {"avisa": 40, "compacta": 60}) if k.startswith("COLMENA_CTX_")]


def test_fusionar_settings_con_archivo_o_json(tmp_path):
    from orquestador.motores import fusionar_settings
    import json
    f = tmp_path / "hooks.json"
    f.write_text('{"hooks":{"Stop":[]}}')
    argv = ["claude", "--settings", str(f), "--permission-mode", "auto"]
    out = fusionar_settings(argv, ["--settings", '{"autoCompactWindow":5}'])
    assert _settings(out) == {"hooks": {"Stop": []}, "autoCompactWindow": 5} and out[-2:] == ["--permission-mode", "auto"]
    assert fusionar_settings(["claude"], ["--settings", '{"a":1}']) == ["claude", "--settings", '{"a":1}']
    assert fusionar_settings(argv, []) == argv
    # archivo ilegible: no se inventa nada, queda el argv original
    assert fusionar_settings(["claude", "--settings", str(tmp_path / "no.json")], ["--settings", "{}"]) == \
        ["claude", "--settings", str(tmp_path / "no.json")]


def test_env_obrera_saca_las_COLMENA_CTX_heredadas(monkeypatch):
    monkeypatch.setenv("COLMENA_CTX_SAVE_PCT", "5")
    monkeypatch.setenv("COLMENA_CTX_WARN_PCT", "6")
    for ia in ("claude", "cursor", "codex"):
        assert not [k for k in env_obrera(ia) if k.startswith("COLMENA_CTX_")]
    assert env_obrera("claude", {"avisa": 40, "compacta": 60})["COLMENA_CTX_SAVE_PCT"] == "40"


def test_fusionar_settings_junta_el_env_en_vez_de_pisarlo(tmp_path):
    from orquestador.motores import fusionar_settings
    f = tmp_path / "hooks.json"
    f.write_text('{"env":{"OTRA":"1"},"hooks":{}}')
    out = fusionar_settings(["claude", "--settings", str(f)], ["--settings", '{"env":{"COLMENA_CTX_WARN_PCT":"60"}}'])
    assert _settings(out)["env"] == {"OTRA": "1", "COLMENA_CTX_WARN_PCT": "60"}


def test_fusionar_settings_ilegible_avisa_sin_el_contenido(tmp_path, caplog):
    from orquestador.motores import fusionar_settings
    f = tmp_path / "hooks.json"
    f.write_text("secreto-no-json")
    with caplog.at_level("WARNING"):
        out = fusionar_settings(["claude", "--settings", str(f)], ["--settings", "{}"])
    assert out == ["claude", "--settings", str(f)]
    assert caplog.records and "secreto-no-json" not in caplog.text and str(f) not in caplog.text
