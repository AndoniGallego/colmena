import io
import json

import pytest

from orquestador.ganchos import colmena_gancho as g
from orquestador.ganchos import definiciones as d

ENV_CTX = {"XDG_RUNTIME_DIR": "/run/x", "COLMENA_GANCHO_ORIGEN": "global", "COLMENA_CTX_SAVE_PCT": "35", "COLMENA_CTX_WARN_PCT": "40"}
ENV = {**ENV_CTX, "COLMENA_GANCHO_MODO": "contexto"}


def asistente(tokens, modelo="claude-opus-4-7", **extra):
    usage = {"input_tokens": 10, "cache_read_input_tokens": tokens - 20, "cache_creation_input_tokens": 10, "output_tokens": 5}
    return json.dumps({"type": "assistant", "message": {"model": modelo, "usage": usage}, **extra})


def transcript(tmp_path, *lineas):
    ruta = tmp_path / "t.jsonl"
    ruta.write_text("\n".join(lineas) + "\n", "utf-8")
    return str(ruta)


def entrada(ruta, **extra):
    return {"hook_event_name": "UserPromptSubmit", "session_id": "s1", "transcript_path": ruta, "prompt": "hola", **extra}


def linea(salida):
    return json.loads(salida)["hookSpecificOutput"]["additionalContext"]


def test_sobre_el_umbral_de_guardar_inyecta_una_linea(tmp_path):
    salida = g.contexto_usado(entrada(transcript(tmp_path, asistente(370_000))), ENV)
    assert json.loads(salida)["hookSpecificOutput"]["hookEventName"] == "UserPromptSubmit"
    assert linea(salida) == "Contexto usado: 37% (guardar al 35%, compactar al 40%)."


def test_por_debajo_no_inyecta_nada(tmp_path):
    assert g.contexto_usado(entrada(transcript(tmp_path, asistente(340_000))), ENV) is None


def test_defaults_20_y_25_sin_variables(tmp_path):
    ruta = transcript(tmp_path, asistente(210_000))
    assert linea(g.contexto_usado(entrada(ruta), {})) == "Contexto usado: 21% (guardar al 20%, compactar al 25%)."
    assert g.contexto_usado(entrada(transcript(tmp_path, asistente(190_000))), {}) is None


def test_variables_invalidas_caen_a_defaults(tmp_path):
    env = {"COLMENA_CTX_SAVE_PCT": "x", "COLMENA_CTX_WARN_PCT": "0"}
    assert "guardar al 20%, compactar al 25%" in linea(g.contexto_usado(entrada(transcript(tmp_path, asistente(300_000))), env))


def test_prefijo_colmena_tambien_vale(tmp_path):
    env = {"COLMENA_CTX_SAVE_PCT": "10", "COLMENA_CTX_WARN_PCT": "15"}
    assert "guardar al 10%, compactar al 15%" in linea(g.contexto_usado(entrada(transcript(tmp_path, asistente(120_000))), env))


def test_haiku_tiene_ventana_de_200k(tmp_path):
    ruta = transcript(tmp_path, asistente(80_000, modelo="claude-haiku-4-5-20251001"))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 40%")


def test_usa_el_ultimo_mensaje_del_hilo_principal(tmp_path):
    ruta = transcript(tmp_path, asistente(100_000), asistente(380_000), asistente(900_000, isSidechain=True), json.dumps({"type": "user"}))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 38%")


def test_solo_lee_la_cola_de_un_transcript_enorme(tmp_path):
    relleno = json.dumps({"type": "user", "message": "x" * 1000})
    ruta = transcript(tmp_path, *([relleno] * 2000), asistente(400_000))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 40%")


@pytest.mark.parametrize("ruta", [None, "", "relativa.jsonl", "/no/existe.jsonl", 5])
def test_sin_transcript_usable_no_inyecta(ruta):
    assert g.contexto_usado(entrada(ruta), ENV) is None


def test_transcript_roto_o_sin_usage_no_inyecta(tmp_path):
    assert g.contexto_usado(entrada(transcript(tmp_path, "basura", '{"type":"assistant"}', '{"type":"assistant","message":{"usage":3}}')), ENV) is None


def test_otros_eventos_y_subagentes_no_inyectan(tmp_path):
    ruta = transcript(tmp_path, asistente(500_000))
    assert g.contexto_usado({**entrada(ruta), "hook_event_name": "Stop"}, ENV) is None
    assert g.contexto_usado(entrada(ruta, agent_id="ag1"), ENV) is None


def correr(ent, env=ENV, conectar=None):
    out = io.StringIO()
    llamadas = []

    def _conectar(*a):
        llamadas.append(a)
        raise FileNotFoundError()

    g.main(stdin=io.StringIO(json.dumps(ent)), stdout=out, environ=env, conectar=conectar or _conectar, salir=lambda c: None)
    return out.getvalue(), llamadas


def test_modo_contexto_imprime_la_linea_sin_tocar_el_socket(tmp_path):
    salida, llamadas = correr(entrada(transcript(tmp_path, asistente(370_000))))
    assert linea(salida).startswith("Contexto usado: 37%")
    assert llamadas == []


def test_modo_contexto_sin_umbral_no_imprime_nada(tmp_path):
    assert correr(entrada(transcript(tmp_path, asistente(100_000)))) == ("", [])


def test_el_gancho_de_telemetria_no_emite_la_linea(tmp_path):
    salida, llamadas = correr(entrada(transcript(tmp_path, asistente(370_000))), ENV_CTX)
    assert salida == "" and len(llamadas) == 1


@pytest.mark.parametrize("extra", [{"COLMENA_SESION": "x"}, {"COLMENA_OBRERA_FONDO": "1"}])
def test_modo_contexto_respeta_el_filtro_anti_duplicado(tmp_path, extra):
    assert correr(entrada(transcript(tmp_path, asistente(370_000))), {**ENV, **extra})[0] == ""


def test_modo_contexto_con_origen_settings_en_sesion_colmena_si_inyecta(tmp_path):
    env = {**ENV, "COLMENA_SESION": "x", "COLMENA_GANCHO_ORIGEN": "settings"}
    assert linea(correr(entrada(transcript(tmp_path, asistente(370_000))), env)[0]).startswith("Contexto usado")


def test_user_prompt_submit_mantiene_la_telemetria_async_y_suma_el_comando_sincrono():
    defs = d.definiciones_hooks(d.SCRIPT, espera=120)
    tele, ctx = defs["UserPromptSubmit"][0]["hooks"]
    assert tele["async"] is True and tele["timeout"] == 10 and "COLMENA_GANCHO_MODO" not in tele["command"]
    assert "async" not in ctx and ctx["timeout"] == 2
    assert ctx["command"].startswith("COLMENA_GANCHO_ORIGEN=global COLMENA_GANCHO_MODO=contexto python3 -I -S ")
    assert ctx["command"].endswith("|| true")
    from orquestador.ganchos import definiciones
    assert definiciones.es_de_colmena(ctx["command"])
    assert defs["Stop"][0]["hooks"][0]["async"] is True


@pytest.mark.parametrize("modelo", ["claude-sonnet-4-6", "claude-sonnet-5-5", "claude-modelo-nuevo", "", "claude-haiku-4-5"])
def test_modelos_de_200k_reciben_la_linea(tmp_path, modelo):
    ruta = transcript(tmp_path, asistente(80_000, modelo=modelo))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 40%")


@pytest.mark.parametrize("modelo", ["claude-opus-5-5", "claude-fable-1", "claude-sonnet-4-6[1m]"])
def test_modelos_de_1m_usan_la_ventana_grande(tmp_path, modelo):
    ruta = transcript(tmp_path, asistente(400_000, modelo=modelo))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 40%")


@pytest.mark.parametrize("modelo", ["claude-opus-4-7", "claude-sonnet-4-6", "claude-sonnet-4-6[1m]", "claude-haiku-4-5-20251001",
                                    "claude-fable-1", "claude-modelo-nuevo", ""])
def test_la_ventana_coincide_con_la_de_statusline(modelo):
    from orquestador import statusline
    assert g.ventana_contexto(modelo) == statusline.context_window(modelo)


def test_sin_mensaje_en_la_cola_lee_hacia_atras_hasta_4mb(tmp_path):
    relleno = json.dumps({"type": "user", "message": "x" * 1000})
    ruta = transcript(tmp_path, asistente(400_000), *([relleno] * 1200))
    assert linea(g.contexto_usado(entrada(ruta), ENV)).startswith("Contexto usado: 40%")


def test_no_lee_mas_de_4mb_hacia_atras(tmp_path):
    relleno = json.dumps({"type": "user", "message": "x" * 1000})
    ruta = transcript(tmp_path, asistente(400_000), *([relleno] * 5000))
    assert g.contexto_usado(entrada(ruta), ENV) is None
