"""Traducciones reales de los errores de MRs, reunión, memoria y guía, con sus parámetros."""
from orquestador.idiomas import CATALOGO


def en(t: str) -> str:
    return CATALOGO.traducir(t, "en")


def test_mr_con_mensaje_de_gitlab():
    assert en("GitLab no te deja: branch is protected") == "GitLab won't allow it: branch is protected"
    assert en("Ese MR no está en tu lista") == "That MR isn't in your list"


def test_tope_de_tokens_con_cifras():
    assert en("Llegaste al tope diario de tokens (1,2M de 1M). Subilo desde Ajustes o escribilo a mano.") == (
        "You've reached the daily token limit (1,2M of 1M). Raise it in Settings or write it by hand.")


def test_memoria_con_numeros():
    assert en("Archivé 3 de 10 antes de que Engram fallara. Respaldo: /tmp/r.json") == (
        "Archived 3 of 10 before Engram failed. Backup: /tmp/r.json")
    assert en("Elegí entre 2 y 8 memorias distintas") == "Choose between 2 and 8 different memories"


def test_reunion_y_voz_con_parametros():
    assert en("El texto no puede pasar de 500 caracteres.") == "The text can't be longer than 500 characters."
    assert en("el audio supera los 30 segundos") == "the audio is longer than 30 seconds"


def test_codigos_viajan_igual_y_terminales_traduce_el_motivo():
    assert en("sin_guia") == "sin_guia"
    assert en("Las terminales no responden: Ocupado.") == "The terminals aren't responding: Busy."
