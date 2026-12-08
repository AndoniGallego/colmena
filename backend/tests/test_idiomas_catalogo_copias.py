from orquestador.idiomas import traducir


def test_plantilla_con_numero():
    assert traducir("La nota es muy larga para un ticket: máximo 500 caracteres", "en") == \
        "The note is too long for a ticket: 500 characters at most"


def test_plantilla_con_ruta_y_rama():
    assert traducir("src/a.py caería fuera de la copia", "en") == "src/a.py would end up outside the copy"
    assert traducir("No encuentro la rama feature/x en origin", "en") == "Couldn't find the branch feature/x on origin"


def test_valor_capturado_se_traduce():
    assert traducir("No la corro: la corrida anterior sigue abierta", "en") == \
        "Not running it: the previous run is still open"
    assert traducir("No la corro: ya hay 3 corridas en curso", "en") == \
        "Not running it: 3 runs are already in progress"


def test_exacto_y_castellano_intacto():
    assert traducir("Esa mudanza ya se hizo", "en") == "That move was already done"
    assert traducir("Esa mudanza ya se hizo", "es") == "Esa mudanza ya se hizo"


def test_mensaje_con_dos_marcadores_del_mismo_texto():
    assert traducir("El tab cambió, revisalo de nuevo", "en") == "The tab changed. Check it again."


def test_frases_viejas_de_cursor_siguen_en_ingles_para_el_historial():
    assert traducir("Cursor no está disponible", "en") == "Cursor isn't available"
    assert traducir("Cursor tardó demasiado", "en") == "Cursor took too long"
    assert traducir("Cursor terminó con error", "en") == "Cursor finished with an error"
