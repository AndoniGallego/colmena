import stat

from orquestador.dialogos_desconocidos import GuardaDesconocidos


def _archivos(directorio):
    return sorted(p for p in directorio.iterdir() if p.is_file())


def test_guarda_la_pantalla_redactada_y_privada(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd")
    secreto = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
    ruta = g.guardar(f"linea uno\ncurl -H 'Authorization: token {secreto}'\n Do you want to proceed?\n", "formato no reconocido", "2.1.349")
    assert ruta is not None and ruta.parent == tmp_path / "dd"
    texto = ruta.read_text(encoding="utf-8")
    assert secreto not in texto and "Do you want to proceed?" in texto
    assert "2.1.349" in texto and "formato no reconocido" in texto
    assert stat.S_IMODE(ruta.stat().st_mode) == 0o600
    assert stat.S_IMODE((tmp_path / "dd").stat().st_mode) == 0o700


def test_la_misma_pantalla_no_se_guarda_dos_veces(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd")
    assert g.guardar("pantalla rara\n", "x", "v") is not None
    assert g.guardar("pantalla rara\n", "x", "v") is None
    assert len(_archivos(tmp_path / "dd")) == 1


def test_tope_de_archivos_borra_los_mas_viejos(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd", max_archivos=3)
    rutas = [g.guardar(f"pantalla {i}\n", "x", "v") for i in range(5)]
    quedan = _archivos(tmp_path / "dd")
    assert quedan == sorted(rutas[-3:])


def test_tamanio_acotado(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd", max_bytes=2000)
    ruta = g.guardar("\n".join(f"linea {i} " + "x" * 100 for i in range(500)), "x", "v")
    texto = ruta.read_text(encoding="utf-8")
    assert len(texto.encode()) <= 2000 and "linea 499" in texto


def test_un_error_de_disco_no_rompe(tmp_path):
    archivo = tmp_path / "no-es-carpeta"
    archivo.write_text("x")
    assert GuardaDesconocidos(archivo).guardar("pantalla\n", "x", "v") is None


def test_token_partido_entre_dos_lineas_se_tapa_entero(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd")
    token = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
    ancho = 60
    linea = " git push https://x/y.git --token " + token
    pantalla = "─" * ancho + "\n" + linea[:ancho] + "\n" + linea[ancho:] + "\n Do you want to proceed?\n"
    assert len(linea[:ancho]) == ancho and token[-10:] in linea[ancho:]
    texto = g.guardar(pantalla, "x", "v").read_text(encoding="utf-8")
    assert token[-10:] not in texto and "Do you want to proceed?" in texto


def test_asignaciones_tipo_env_se_tapan(tmp_path):
    g = GuardaDesconocidos(tmp_path / "dd")
    texto = g.guardar(" STRIPE_SK=sk_live_abc123def456 npm run pagar\nDB_HOST=10.0.0.7\n", "x", "v").read_text(encoding="utf-8")
    assert "sk_live_abc123def456" not in texto and "10.0.0.7" not in texto and "npm run pagar" in texto


def test_poda_por_antiguedad_y_no_por_nombre(tmp_path):
    import os
    carpeta = tmp_path / "dd"
    carpeta.mkdir(mode=0o700)
    viejo = carpeta / "zzzz-viejo.txt"
    viejo.write_text("viejo")
    os.utime(viejo, (1, 1))
    g = GuardaDesconocidos(carpeta, max_archivos=2)
    g.guardar("pantalla 1\n", "x", "v")
    g.guardar("pantalla 2\n", "x", "v")
    assert not viejo.exists() and len(_archivos(carpeta)) == 2


def test_no_sigue_un_symlink_en_la_carpeta(tmp_path):
    destino = tmp_path / "otra"
    destino.mkdir()
    destino.chmod(0o755)
    enlace = tmp_path / "dd"
    enlace.symlink_to(destino)
    assert GuardaDesconocidos(enlace).guardar("pantalla\n", "x", "v") is None
    assert stat.S_IMODE(destino.stat().st_mode) == 0o755 and list(destino.iterdir()) == []
