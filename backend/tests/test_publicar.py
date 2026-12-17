import json
import shlex
import sys
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from orquestador import foto_reinicio as fr
from orquestador import publicar as pub

AHORA = datetime(2026, 12, 11, 15, 0, tzinfo=timezone.utc)
TAB = {"espacios": [{"id": "e1", "nombre": "T"}],
       "sesiones": [{"id": "g1:p2", "espacio_id": "e1", "nombre": "A", "programa": "claude", "estado": "idle",
                     "claude_session_id": "c", "cwd": "/x", "cwd_primer_plano": None, "titulo": "⠋ hola"}]}


class Mundo:
    def __init__(self, tmp_path, rama="main", sucio="", fallan=(), tab=TAB):
        self.llamadas = []
        self.salida = []
        self.rama, self.sucio, self.fallan, self.tab = rama, sucio, set(fallan), tab
        self.dir = tmp_path
        self.foto_al_reiniciar = None

    def correr(self, args, cwd):
        self.llamadas.append((list(args), str(cwd)))
        if args[:2] == ["git", "rev-parse"]:
            return 0, self.rama + "\n"
        if args[:2] == ["git", "status"]:
            return 0, self.sucio
        if args[0] == "systemd-run":
            self.foto_al_reiniciar = (self.dir / fr.ARCHIVO).exists()
        for clave in self.fallan:
            if clave in args[0] or clave in args:
                return 1, ""
        return 0, ""

    async def tablero_(self):
        if isinstance(self.tab, Exception):
            raise self.tab
        return self.tab

    def tablero(self):
        import asyncio
        return asyncio.run(self.tablero_())

    def publicar(self, **kw):
        base = dict(guardian=False, ensayo=False, correr=self.correr, tablero=self.tablero, directorio=self.dir,
                    cfg=SimpleNamespace(protected_workspaces=[]), ahora=lambda: AHORA,
                    imprimir=self.salida.append, repo="/repo", es_interna=lambda c: False,
                    fondo=lambda: [])
        base.update(kw)
        return pub.publicar(**base)

    def comandos(self):
        return [" ".join(a) for a, _ in self.llamadas]


def efectivas(m):
    return [c for c in m.comandos() if not c.startswith("git ")]


def test_se_niega_fuera_de_main(tmp_path):
    m = Mundo(tmp_path, rama="feature/x")
    assert m.publicar() == 1
    assert efectivas(m) == []


def test_se_niega_con_cambios(tmp_path):
    m = Mundo(tmp_path, sucio=" M a.py\n")
    assert m.publicar() == 1
    assert efectivas(m) == []


def test_orden_con_guardian(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True) == 0
    llam = [(a, c) for a, c in m.llamadas if not a[0] == "git"]
    assert "ganchos instalar --si" in " ".join(llam[0][0])
    assert llam[1][0][:3] == ["npm", "run", "build"] and llam[1][1].endswith("frontend")
    assert llam[2][0][0] == "systemd-run" and len(llam) == 3
    cadena = llam[2][0][-1]
    assert cadena.index("restart colmena-guardian") < cadena.index("restart orquestador")
    assert m.foto_al_reiniciar is True
    assert (tmp_path / fr.ARCHIVO).exists()
    assert "g1:p2" in (tmp_path / fr.ARCHIVO).read_text()


def test_sin_guardian_no_hay_foto_y_solo_reinicia_orquestador(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar() == 0
    assert not (tmp_path / fr.ARCHIVO).exists()
    cadena = efectivas(m)[-1]
    assert "restart orquestador" in cadena and "colmena-guardian" not in cadena


def test_build_falla_no_reinicia_ni_deja_foto(tmp_path):
    m = Mundo(tmp_path, fallan=["npm"])
    assert m.publicar(guardian=True) == 1
    assert not any(c.startswith("systemd-run") for c in m.comandos())
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_guardian_caido_no_reinicia_sin_foto(tmp_path):
    m = Mundo(tmp_path, tab=OSError("sin socket"))
    assert m.publicar(guardian=True) == 1
    assert not any(c.startswith("systemd-run") for c in m.comandos())
    assert not (tmp_path / fr.ARCHIVO).exists()
    assert any("guardián" in s for s in m.salida)


def test_systemd_run_que_explota_borra_la_foto(tmp_path):
    m = Mundo(tmp_path)
    original = m.correr

    def correr(args, cwd):
        if args[0] == "systemd-run":
            raise FileNotFoundError("systemd-run")
        return original(args, cwd)

    m.correr = correr
    assert m.publicar(guardian=True) == 1
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_systemd_run_falla_borra_la_foto(tmp_path):
    m = Mundo(tmp_path, fallan=["systemd-run"])
    assert m.publicar(guardian=True) == 1
    assert not (tmp_path / fr.ARCHIVO).exists()


def test_ensayo_no_corre_ni_guarda(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, ensayo=True) == 0
    assert efectivas(m) == []
    assert not (tmp_path / fr.ARCHIVO).exists()
    assert any("g1:p2" in s or "A" in s for s in m.salida)


def test_foto_reciente_bloquea_republicar_sin_ensenar_forzar(tmp_path):
    fr.guardar(tmp_path, [], AHORA)
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True) == 1
    assert efectivas(m) == []
    assert not any("forzar" in x for x in m.salida)


def test_ensayo_no_aplica_los_chequeos_solo_los_informa(tmp_path):
    fr.guardar(tmp_path, [], AHORA)
    pub.private_write(tmp_path / pub.MARCA, json.dumps({"v": 1, "epoch": int(AHORA.timestamp())}))
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, ensayo=True) == 0
    assert efectivas(m) == []
    avisos = [x for x in m.salida if "reciente" in x or "20 minutos" in x]
    assert len(avisos) == 2 and all(x.startswith("[ensayo]") for x in avisos)


def test_la_marca_se_escribe_antes_de_systemd_run(tmp_path):
    m = Mundo(tmp_path)
    original = m.correr
    visto = {}

    def correr(args, cwd):
        if args[0] == "systemd-run":
            visto["marca"] = (tmp_path / pub.MARCA).exists()
        return original(args, cwd)

    m.correr = correr
    assert m.publicar() == 0
    assert visto == {"marca": True}


def test_systemd_run_que_explota_borra_la_marca(tmp_path):
    m = Mundo(tmp_path)
    original = m.correr

    def correr(args, cwd):
        if args[0] == "systemd-run":
            raise FileNotFoundError("systemd-run")
        return original(args, cwd)

    m.correr = correr
    assert m.publicar() == 1
    assert not (tmp_path / pub.MARCA).exists()


def test_foto_incluye_sesiones_con_fondo_aunque_el_titulo_este_quieto(tmp_path):
    quieta = {"espacios": [{"id": "e1", "nombre": "T"}],
              "sesiones": [{**TAB["sesiones"][0], "titulo": "✳ quieta"}]}
    m = Mundo(tmp_path, tab=quieta)
    assert m.publicar(guardian=True, fondo=lambda: ["g1:p2"]) == 0
    assert "g1:p2" in (tmp_path / fr.ARCHIVO).read_text()


def test_si_el_servidor_no_responde_sigue_con_el_spinner(tmp_path):
    def explota():
        raise OSError("sin socket")

    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, fondo=explota) == 0
    assert "g1:p2" in (tmp_path / fr.ARCHIVO).read_text()


def test_servidor_sin_respuesta_none_tambien_sigue(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, fondo=lambda: None) == 0
    assert "g1:p2" in (tmp_path / fr.ARCHIVO).read_text()


def test_forzar_con_guardian_une_la_foto_vieja_con_las_nuevas_sin_duplicar(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}, {"pane_id": "g1:p2", "nombre": "A"}],
               AHORA - timedelta(minutes=5))
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, forzar=True) == 0
    datos = json.loads((tmp_path / fr.ARCHIVO).read_text())
    assert sorted(x["pane_id"] for x in datos["sesiones"]) == ["g1:p2", "viejo"]
    assert datos["creada"] == int(AHORA.timestamp())


def test_forzar_sin_guardian_no_toca_la_foto_vieja(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}], AHORA)
    antes = (tmp_path / fr.ARCHIVO).read_text()
    m = Mundo(tmp_path)
    assert m.publicar(forzar=True) == 0
    assert (tmp_path / fr.ARCHIVO).read_text() == antes


def test_forzar_con_build_roto_deja_la_foto_vieja_intacta(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}], AHORA)
    antes = (tmp_path / fr.ARCHIVO).read_text()
    m = Mundo(tmp_path, fallan=["npm"])
    assert m.publicar(guardian=True, forzar=True) == 1
    assert (tmp_path / fr.ARCHIVO).read_text() == antes


def test_foto_vencida_no_se_une(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}], AHORA - timedelta(minutes=20))
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True) == 0
    assert "viejo" not in (tmp_path / fr.ARCHIVO).read_text()


def test_systemd_run_que_falla_con_foto_vieja_la_restaura(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}], AHORA)
    m = Mundo(tmp_path, fallan=["systemd-run"])
    assert m.publicar(guardian=True, forzar=True) == 1
    texto = (tmp_path / fr.ARCHIVO).read_text()
    assert "viejo" in texto and "g1:p2" not in texto


def test_marca_de_ultima_publicacion_frena_la_siguiente(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar() == 0
    assert (tmp_path / pub.MARCA).exists()
    m2 = Mundo(tmp_path)
    assert m2.publicar(ahora=lambda: AHORA + timedelta(minutes=19)) == 1
    assert efectivas(m2) == []
    assert not any("forzar" in x for x in m2.salida)
    assert any("ya terminó" in x for x in m2.salida)
    m3 = Mundo(tmp_path)
    assert m3.publicar(ahora=lambda: AHORA + timedelta(minutes=21)) == 0
    m4 = Mundo(tmp_path)
    assert m4.publicar(ahora=lambda: AHORA + timedelta(minutes=12), forzar=True) == 0


def test_forzar_salta_la_marca(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar() == 0
    m2 = Mundo(tmp_path)
    assert m2.publicar(forzar=True) == 0


def test_no_deja_marca_si_el_build_falla_o_en_ensayo(tmp_path):
    assert Mundo(tmp_path, fallan=["npm"]).publicar() == 1
    assert not (tmp_path / pub.MARCA).exists()
    assert Mundo(tmp_path).publicar(ensayo=True) == 0
    assert not (tmp_path / pub.MARCA).exists()


def test_systemd_run_que_falla_no_deja_marca(tmp_path):
    assert Mundo(tmp_path, fallan=["systemd-run"]).publicar() == 1
    assert not (tmp_path / pub.MARCA).exists()


def test_si_falla_reiniciar_el_guardian_borra_la_foto_y_igual_reinicia_el_orquestador(tmp_path):
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True) == 0
    cadena = efectivas(m)[-1].split(" sh -c ", 1)[1]
    ruta = str(tmp_path / fr.ARCHIVO)
    esperado = (f"systemctl --user restart colmena-guardian || rm -f {shlex.quote(ruta)}; "
                "systemctl --user restart orquestador")
    assert cadena == esperado


def test_ruta_con_espacios_queda_entre_comillas(tmp_path):
    d = tmp_path / "con espacio"
    d.mkdir()
    m = Mundo(d)
    assert m.publicar(guardian=True) == 0
    assert shlex.quote(str(d / fr.ARCHIVO)) in efectivas(m)[-1]


def test_cli_rutea_publicar(monkeypatch):
    from orquestador import cli

    visto = {}

    def falso(*, guardian, ensayo, forzar=False):
        visto.update(guardian=guardian, ensayo=ensayo, forzar=forzar)
        return 0

    monkeypatch.setattr(cli, "publicar_cmd", falso)
    monkeypatch.setattr(sys, "argv", ["orquestador", "publicar", "--guardian", "--ensayo", "--forzar"])
    try:
        cli.main()
    except SystemExit as e:
        assert e.code == 0
    assert visto == {"guardian": True, "ensayo": True, "forzar": True}


def test_systemd_run_que_falla_deja_la_foto_vieja_byte_a_byte(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}], AHORA - timedelta(minutes=5))
    antes = (tmp_path / fr.ARCHIVO).read_bytes()
    m = Mundo(tmp_path, fallan=["systemd-run"])
    assert m.publicar(guardian=True, forzar=True, ahora=lambda: AHORA + timedelta(minutes=1)) == 1
    assert (tmp_path / fr.ARCHIVO).read_bytes() == antes
    assert json.loads(antes)["creada"] == int((AHORA - timedelta(minutes=5)).timestamp())


def test_systemd_run_que_falla_restaura_la_marca_previa(tmp_path):
    hace5 = AHORA - timedelta(minutes=5)
    pub.private_write(tmp_path / pub.MARCA, json.dumps({"v": 1, "epoch": int(hace5.timestamp())}))
    antes = (tmp_path / pub.MARCA).read_bytes()
    assert Mundo(tmp_path, fallan=["systemd-run"]).publicar(forzar=True) == 1
    assert (tmp_path / pub.MARCA).read_bytes() == antes
    m = Mundo(tmp_path)
    assert m.publicar() == 1
    assert efectivas(m) == []


def test_dos_publicaciones_simultaneas_solo_pasa_una(tmp_path):
    import fcntl
    with open(tmp_path / "publicar.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        m = Mundo(tmp_path)
        assert m.publicar(forzar=True) == 1
        assert efectivas(m) == []
        assert any("otra publicación" in x for x in m.salida)
        assert not any("forzar" in x for x in m.salida)
    assert Mundo(tmp_path).publicar(forzar=True) == 0


def test_el_ensayo_no_toma_el_lock(tmp_path):
    import fcntl
    with open(tmp_path / "publicar.lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert Mundo(tmp_path).publicar(ensayo=True) == 0


def test_ensayo_con_guardian_lista_tambien_las_sesiones_de_la_foto_vieja(tmp_path):
    fr.guardar(tmp_path, [{"pane_id": "viejo", "nombre": "V"}, {"pane_id": "g1:p2", "nombre": "A"}],
               AHORA - timedelta(minutes=5))
    m = Mundo(tmp_path)
    assert m.publicar(guardian=True, ensayo=True, forzar=True) == 0
    despertadas = [x for x in m.salida if "despertaría a" in x]
    assert len(despertadas) == 2
    assert any("viejo" in x for x in despertadas) and any("g1:p2" in x for x in despertadas)


def test_lock_que_no_se_puede_abrir_dice_la_causa_y_no_otra_publicacion(tmp_path):
    m = Mundo(tmp_path / "no-existe")
    assert m.publicar(forzar=True) == 1
    assert efectivas(m) == []
    assert not any("otra publicación" in x for x in m.salida)
    assert any("lock" in x.lower() or "no pude" in x.lower() for x in m.salida)


def test_flock_que_falla_por_otra_causa_no_dice_otra_publicacion(tmp_path, monkeypatch):
    import errno
    import fcntl

    def roto(*a, **k):
        raise OSError(errno.ENOLCK, "sin locks")

    monkeypatch.setattr(fcntl, "flock", roto)
    m = Mundo(tmp_path)
    assert m.publicar(forzar=True) == 1
    assert efectivas(m) == []
    assert not any("otra publicación" in x for x in m.salida)
