import json

import pytest

from orquestador.ganchos import colmena_gancho as g

SID = "8d889181-aaaa-bbbb-cccc-000000000001"


def base(evento, **extra):
    return {"hook_event_name": evento, "session_id": SID, "cwd": "/tmp/p", "transcript_path": "/tmp/t.jsonl", **extra}


@pytest.mark.parametrize("tope", [4096])
@pytest.mark.parametrize("delta,recortado", [(-1, False), (0, False), (1, True)])
def test_recorte_tool_input_limites(tope, delta, recortado):
    cmd = "x" * (tope - len(json.dumps({"command": ""})) + delta)
    m = g.armar_mensaje(base("PreToolUse", tool_name="Bash", tool_use_id="t1", tool_input={"command": cmd}), {})
    assert m["datos"].get("recortado", False) is recortado
    ti = m["datos"]["tool_input"]
    if isinstance(ti, str):
        assert len(ti.encode()) <= tope
    else:
        assert len(json.dumps(ti, ensure_ascii=False).encode()) <= tope


def test_recorte_multibyte_no_rompe():
    texto, cortado = g.recortar_texto("ñ" * 5000, 8191)
    assert cortado and len(texto.encode()) <= 8191
    texto.encode("utf-8")  # no lanza


def test_permission_request_hasta_48k_y_mensaje_final_8k():
    m = g.armar_mensaje(base("PermissionRequest", tool_name="Bash", tool_use_id="t1",
                             tool_input={"command": "a" * 40000}, permission_suggestions=[{"type": "setMode"}]), {})
    assert "recortado" not in m["datos"] and "permission_suggestions" not in m["datos"]
    s = g.armar_mensaje(base("Stop", last_assistant_message="z" * 9000), {})
    assert len(s["datos"]["last_assistant_message"].encode()) <= 8192 and s["datos"]["recortado"] is True
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_user_prompt_submit_no_manda_el_prompt():
    m = g.armar_mensaje(base("UserPromptSubmit", prompt="secreto"), {})
    assert "secreto" not in json.dumps(m)


@pytest.mark.parametrize("env,manda", [
    ({"COLMENA_SESION": "g1:p1", "COLMENA_GANCHO_ORIGEN": "global"}, False),
    ({"COLMENA_SESION": "g1:p1", "COLMENA_GANCHO_ORIGEN": "settings"}, True),
    ({"COLMENA_GANCHO_ORIGEN": "global"}, True),
    ({"COLMENA_GANCHO_ORIGEN": "settings"}, True),
])
def test_dedup_global_settings(env, manda):
    assert (g.armar_mensaje(base("Stop"), env) is not None) is manda


def test_identificacion_orden():
    herdr = {"HERDR_PANE_ID": "w1:p1", "HERDR_TAB_ID": "w1:t1", "HERDR_WORKSPACE_ID": "w1"}
    assert g.ids_de(base("Stop"), {"COLMENA_SESION": "g1:p1", **herdr}) == {
        "colmena": "g1:p1", "herdr_pane": None, "herdr_tab": None, "herdr_workspace": None, "claude": SID}
    assert g.ids_de(base("Stop"), herdr) == {
        "colmena": None, "herdr_pane": "w1:p1", "herdr_tab": "w1:t1", "herdr_workspace": "w1", "claude": SID}
    assert g.ids_de({}, {}) == {"colmena": None, "herdr_pane": None, "herdr_tab": None, "herdr_workspace": None, "claude": None}


def test_evento_desconocido_none_y_espera():
    assert g.armar_mensaje(base("Raro"), {}) is None
    pr = g.armar_mensaje(base("PermissionRequest", tool_name="Bash", tool_use_id="t1", tool_input={}), {})
    ask = g.armar_mensaje(base("PermissionRequest", tool_name="AskUserQuestion", tool_use_id="t2", tool_input={}), {})
    plan = g.armar_mensaje(base("PermissionRequest", tool_name="ExitPlanMode", tool_use_id="t3", tool_input={}), {})
    assert g.espera_respuesta(pr) and not g.espera_respuesta(ask)
    assert g.espera_respuesta(plan)
    assert not g.espera_respuesta(g.armar_mensaje(base("PreToolUse", tool_name="Bash", tool_use_id="t1"), {}))


def test_ruta_socket():
    assert g.ruta_socket({"XDG_RUNTIME_DIR": "/run/user/1000"}) == "/run/user/1000/colmena/ganchos.sock"
    assert g.ruta_socket({}) is None and g.ruta_socket({"XDG_RUNTIME_DIR": ""}) is None


def _linea(m):
    return (json.dumps(m, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def test_encajar_en_max_rerecorte_caracteres_json():
    """tool_input ~48 KB de comillas y backslashes: el JSON serializado casi duplica tamaño."""
    payload = ('\\"' * 24000)[:48000]
    m = g.armar_mensaje(
        base("PermissionRequest", tool_name="Bash", tool_use_id="t1", tool_input={"command": payload}),
        {},
    )
    assert m is not None
    assert len(_linea(m)) <= g.MAX_MENSAJE
    assert m["datos"].get("recortado") is True


def test_stop_cwd_enorme_respeta_max_mensaje():
    m = g.armar_mensaje(base("Stop", cwd="a" * 100_000), {})
    assert m is not None
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_transcript_path_enorme_respeta_max_mensaje():
    m = g.armar_mensaje(base("Stop", transcript_path="p" * 100_000), {})
    assert m is not None
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_notification_message_enorme_respeta_max_mensaje():
    m = g.armar_mensaje(
        base("Notification", notification_type="info", message="m" * 100_000),
        {},
    )
    assert m is not None
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_session_start_source_enorme_respeta_max_mensaje():
    m = g.armar_mensaje(base("SessionStart", source="s" * 100_000), {})
    assert m is not None
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_armar_mensaje_none_si_ids_no_entran_en_max():
    env = {
        "HERDR_PANE_ID": "w" * 80_000,
        "HERDR_TAB_ID": "t" * 80_000,
        "HERDR_WORKSPACE_ID": "x" * 80_000,
    }
    assert g.armar_mensaje(base("Stop"), env) is None


def test_armar_mensaje_none_si_campo_fijo_no_entra_en_max():
    m = g.armar_mensaje(
        base(
            "PermissionRequest",
            tool_name="Bash",
            tool_use_id="u" * 100_000,
            tool_input={"command": "ls"},
        ),
        {},
    )
    assert m is None


def test_permission_request_recorta_cwd_antes_que_tool_input():
    m = g.armar_mensaje(
        base(
            "PermissionRequest",
            tool_name="Bash",
            tool_use_id="t1",
            tool_input={"command": "ls"},
            cwd="c" * 100_000,
        ),
        {},
    )
    assert m is not None
    assert m["datos"]["tool_input"] == {"command": "ls"}
    assert len(_linea(m)) <= g.MAX_MENSAJE


def test_post_tool_use_failure_viaja_con_error_recortado_e_interrupcion():
    m = g.armar_mensaje(base("PostToolUseFailure", tool_name="Bash", tool_use_id="t1",
                             tool_input={"command": "pytest"}, error="Exit code 1\n" + "x" * 2000,
                             is_interrupt=False, duration_ms=5), {})
    assert m is not None and m["evento"] == "PostToolUseFailure"
    d = m["datos"]
    assert d["tool_name"] == "Bash" and d["tool_use_id"] == "t1" and d["tool_input"] == {"command": "pytest"}
    assert d["error"].startswith("Exit code 1") and len(d["error"].encode()) <= 512
    assert d["is_interrupt"] is False
    assert d["recortado"] is True


def test_stop_reenvia_stop_hook_active_y_tiene_estado():
    m = g.armar_mensaje({"hook_event_name": "Stop", "stop_hook_active": True,
                         "last_assistant_message": "hola\n```estado\n{\"hizo\":\"x\"}\n```"}, {})
    assert m["datos"]["stop_hook_active"] is True and m["datos"]["tiene_estado"] is True


def test_stop_recortado_conserva_tiene_estado():
    texto = "x" * 9000 + "\n```estado\n{\"hizo\":\"x\"}\n```"
    m = g.armar_mensaje({"hook_event_name": "Stop", "last_assistant_message": texto}, {})
    assert m["datos"]["recortado"] is True and m["datos"]["tiene_estado"] is True


def test_stop_sin_estado_ni_activo():
    m = g.armar_mensaje({"hook_event_name": "Stop", "last_assistant_message": "hola"}, {})
    assert m["datos"]["stop_hook_active"] is False and m["datos"]["tiene_estado"] is False


def test_user_prompt_manda_solo_el_booleano_de_aviso_nunca_el_texto():
    aviso = "Colmena: la sesión «X» que pediste terminó. <<<DATOS EXTERNOS: e >>> y <<<FIN DATOS EXTERNOS>>>"
    m = g.armar_mensaje({"hook_event_name": "UserPromptSubmit", "prompt": aviso}, {})
    assert m["datos"]["es_aviso_colmena"] is True
    assert "prompt" not in m["datos"] and aviso not in json.dumps(m)
    m = g.armar_mensaje({"hook_event_name": "UserPromptSubmit", "prompt": "Colmena: hola"}, {})
    assert m["datos"]["es_aviso_colmena"] is False
    m = g.armar_mensaje({"hook_event_name": "UserPromptSubmit", "prompt": "hola <<<DATOS EXTERNOS"}, {})
    assert m["datos"]["es_aviso_colmena"] is False


@pytest.mark.parametrize("evento", ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest"])
def test_reenvia_agent_id_de_subagente(evento):
    m = g.armar_mensaje(base(evento, tool_name="Bash", tool_use_id="t1", agent_id="a1b2c3", agent_type="general-purpose"), {})
    assert m["datos"]["agent_id"] == "a1b2c3"


def test_sin_agent_id_en_hilo_principal():
    m = g.armar_mensaje(base("PreToolUse", tool_name="Bash", tool_use_id="t1"), {})
    assert "agent_id" not in m["datos"]


@pytest.mark.parametrize("agente", [{"x": 1}, "", "a b", "ag/1", "a" * 129])
def test_agent_id_invalido_descarta_el_evento(agente):
    # Sacarle solo el campo lo haría pasar por un evento del hilo principal.
    assert g.armar_mensaje(base("PreToolUse", tool_name="Bash", tool_use_id="t1", agent_id=agente), {}) is None


def test_agent_id_de_128_se_reenvia_entero():
    m = g.armar_mensaje(base("SubagentStop", agent_id="a" * 128), {})
    assert m["datos"]["agent_id"] == "a" * 128


def test_subagent_stop_se_reenvia_con_agent_id():
    m = g.armar_mensaje(base("SubagentStop", agent_id="ag1", agent_type="general-purpose"), {})
    assert m["evento"] == "SubagentStop" and m["datos"]["agent_id"] == "ag1"


def test_subagent_stop_se_instala_como_hook():
    from orquestador.ganchos import definiciones as d

    assert "SubagentStop" in d.definiciones_hooks(d.SCRIPT, espera=120)


@pytest.mark.parametrize("evento", ["PreToolUse", "Stop", "UserPromptSubmit", "PermissionRequest"])
@pytest.mark.parametrize("modo", sorted(g.MODOS_VALIDOS))
def test_permission_mode_valido_viaja(evento, modo):
    m = g.armar_mensaje(base(evento, permission_mode=modo, tool_name="Bash", tool_use_id="t1"), {})
    assert m["datos"]["permission_mode"] == modo


@pytest.mark.parametrize("valor", ["DEFAULT", "yolo", "", 3, None, ["auto"]])
def test_permission_mode_invalido_se_descarta(valor):
    m = g.armar_mensaje(base("Stop", permission_mode=valor), {})
    assert "permission_mode" not in m["datos"]


def test_permission_mode_ausente_no_agrega_clave():
    assert "permission_mode" not in g.armar_mensaje(base("Stop"), {})["datos"]


def test_lista_cerrada_exacta():
    assert g.MODOS_VALIDOS == frozenset({"default", "acceptEdits", "plan", "auto", "dontAsk", "bypassPermissions"})


def test_obrera_de_fondo_no_manda_eventos():
    entrada = {"hook_event_name": "Stop", "cwd": "/r"}
    assert g.armar_mensaje(entrada, {"COLMENA_OBRERA_FONDO": "1"}) is None
    assert g.armar_mensaje(entrada, {}) is not None


def test_user_prompt_manda_un_id_corto_estable_que_distingue_prompts_sin_exponer_el_texto():
    def armar(texto):
        return g.armar_mensaje({"hook_event_name": "UserPromptSubmit", "prompt": texto}, {})["datos"]["prompt_id"]
    a, b = armar("seguí con eso"), armar("otra cosa")
    assert a == armar("seguí con eso") and a != b
    assert len(a) <= 16 and "seguí" not in a


def test_huella_igual_entre_permission_request_y_pre_recortado():
    from orquestador.ganchos import colmena_gancho as g
    from orquestador.ganchos.mensaje import huella_herramienta

    grande = {"file_path": "/a", "content": "x" * 10000}
    pre, recortado = g.recortar_json(grande, g.TOPE_HERRAMIENTA)
    assert recortado and isinstance(pre, str)
    assert huella_herramienta(None, "Write", grande) == huella_herramienta(None, "Write", pre)
    chico = {"command": "ls"}
    assert huella_herramienta(None, "Bash", chico) == huella_herramienta(None, "Bash", json.loads(json.dumps(chico)))
    assert huella_herramienta(None, "Bash", chico) != huella_herramienta("sub1", "Bash", chico)
    assert huella_herramienta(None, "Bash", chico) != huella_herramienta(None, "Bash", {"command": "ls -l"})
    assert huella_herramienta(None, "Bash", None) is None


def test_permission_mode_manual_viaja_como_default():
    m = g.armar_mensaje(base("Stop", permission_mode="manual"), {})
    assert m["datos"]["permission_mode"] == "default"


def test_modo_permiso_del_enrutador_normaliza_manual():
    from orquestador.ganchos.mensaje import modo_permiso

    assert modo_permiso("manual") == "default"
    assert modo_permiso("auto") == "auto"
    assert modo_permiso("otro") is None
