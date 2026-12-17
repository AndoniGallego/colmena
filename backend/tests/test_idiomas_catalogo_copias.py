from orquestador.idiomas import traducir


def test_plantilla_con_numero():
    assert traducir("La nota es muy larga para un ticket: máximo 500 caracteres", "en") == \
        "The note is too long for a ticket: 500 characters at most"


def test_plantilla_con_ruta_y_rama():
    assert traducir("src/a.py caería fuera de la copia", "en") == "src/a.py would end up outside the copy"
    assert traducir("No encuentro la rama feature/x en origin", "en") == "Couldn't find the branch feature/x on origin"


def test_valor_capturado_se_traduce():
    assert traducir("No pude despertar a «Uno»: la notebook estaba apagada o suspendida", "en") == \
        "Couldn't wake «Uno»: the laptop was off or asleep"


def test_exacto_y_castellano_intacto():
    assert traducir("No pude leer la sesión", "en") == "I couldn't read the session"
    assert traducir("No pude leer la sesión", "es") == "No pude leer la sesión"


def test_mensaje_con_dos_marcadores_del_mismo_texto():
    assert traducir("El tab cambió, revisalo de nuevo", "en") == "The tab changed. Check it again."


def test_frases_viejas_de_cursor_siguen_en_ingles_para_el_historial():
    assert traducir("Cursor no está disponible", "en") == "Cursor isn't available"
    assert traducir("Cursor tardó demasiado", "en") == "Cursor took too long"
    assert traducir("Cursor terminó con error", "en") == "Cursor finished with an error"
