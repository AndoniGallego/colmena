"""Traducciones reales al inglés de los textos de terminales y permisos."""
from orquestador.idiomas import CATALOGO


def en(texto):
    return CATALOGO.traducir(texto, "en")


def test_plantilla_con_numero():
    assert en("el comando tiene que tener entre 1 y 4000 caracteres") == "The command must be between 1 and 4000 characters"


def test_plantilla_con_dos_marcadores():
    assert en("Quedó abierto Api; no pude seguir con «Logs»") == "Api is open; I couldn't continue with “Logs”"


def test_plantilla_con_valor_traducible():
    assert en("Las terminales no responden: socket cerrado") == "The terminals aren't responding: socket closed"


def test_clave_exacta_y_pegada_a_marcador():
    assert en("Ya la estoy abriendo") == "I'm already opening it"
    assert en("Este pedido necesita 3 pestañas nuevas y el tope por hora no alcanza") == "This request needs 3 new tabs and the hourly limit isn't enough"


def test_castellano_no_se_toca():
    assert CATALOGO.traducir("Ya se respondió", "es") == "Ya se respondió"
