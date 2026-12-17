import asyncio
import json
import os
import signal
import uuid
from pathlib import Path

import pytest

from orquestador.guardian.lanzador import AjustesGuardian, escribir_hooks
from orquestador.guardian.nucleo import Guardian
from orquestador.guardian.protocolo import INVALIDO, NO_DISPONIBLE, NO_EXISTE, OCUPADA, ErrorProtocolo
from orquestador.guardian.registro import Registro

pytestmark = pytest.mark.pty

FALSO = Path(__file__).resolve().parents[1] / "fixtures" / "falso_claude.py"


def _ajustes() -> AjustesGuardian:
    return AjustesGuardian(
        claude_bin=str(FALSO.resolve()),
        shell="/bin/sh",
        path=os.environ["PATH"],
        columnas=80,
        filas=24,
    )


def _guardian(tmp_path: Path, registro: Registro | None = None, **kw) -> Guardian:
    reg = registro or Registro(tmp_path / "registro.json")
    settings = escribir_hooks(tmp_path / "settings", 130)
    confiable = kw.pop("cwd_confiable", lambda c: True)
    entorno = kw.pop(
        "entorno",
        {"HOME": str(tmp_path), "HERDR_PANE_ID": "w1:p1", "CLAUDECODE": "1", "PATH": os.environ["PATH"]},
    )
    defaults = dict(
        demora_confianza=0.4,
        ventana_confianza=15.0,
        vida_minima=1.0,
        espera_listo=10.0,
    )
    defaults.update(kw)
    return Guardian(reg, _ajustes(), settings, entorno=entorno, cwd_confiable=confiable, **defaults)


class _EsperaEvento:
    def __init__(self) -> None:
        self._q: asyncio.Queue[dict] = asyncio.Queue()
        self._esc = None

    def _cb(self, ev: dict) -> None:
        self._q.put_nowait(ev)

    def enganchar(self, g: Guardian, salida: set[str] | None = None) -> None:
        self._esc = g.escuchar(self._cb, salida=salida or ())

    def cerrar(self) -> None:
        if self._esc:
            self._esc.cerrar()

    async def uno(self, evento: str, *, sesion: str | None = None, timeout: float = 8.0) -> dict:
        async def _match() -> dict:
            while True:
                ev = await self._q.get()
                if ev.get("evento") != evento:
                    continue
                if sesion is not None and ev.get("sesion") != sesion:
                    continue
                return ev

        return await asyncio.wait_for(_match(), timeout)

    async def hasta_leer(self, g: Guardian, sid: str, texto: str, timeout: float = 8.0) -> None:
        async def _poll() -> None:
            while texto not in g.leer(sid):
                await asyncio.sleep(0.05)

        await asyncio.wait_for(_poll(), timeout)


async def _shell_hola(g: Guardian, tmp_path: Path) -> tuple[str, int | None]:
    ev = _EsperaEvento()
    ev.enganchar(g)
    try:
        creado = await g.crear_espacio("demo", str(tmp_path))
        sid = creado["sesion_id"]
        await ev.uno("tablero")
        g.ejecutar(sid, "echo hola")
        await ev.hasta_leer(g, sid, "hola")
        proc = g.proceso(sid)
        pid = proc["shell_pid"]
        await g.cerrar(creado["linea_id"])
        return sid, pid
    finally:
        await g.apagar_ordenado(espera=2)
        ev.cerrar()


def test_shell_crear_ejecutar_cerrar(tmp_path):
    _, pid = asyncio.run(_shell_hola(g := _guardian(tmp_path), tmp_path))
    if pid is not None:
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)


async def _claude_nuevo(g: Guardian, tmp_path: Path) -> None:
    ev = _EsperaEvento()
    ev.enganchar(g)
    try:
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "claude", str(tmp_path), programa="claude")
        sid = res["sesion_id"]
        await asyncio.wait_for(g._sesiones[sid].listo.wait(), 8.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert args["colmena"] == sid
        assert args["herdr"] is False
        assert args["claudecode"] is False
        assert "--session-id" in args["argv"]
        uid = args["argv"][args["argv"].index("--session-id") + 1]
        uuid.UUID(uid)
        reg = g._registro.sesiones[sid]
        assert reg.claude_session_id == uid
        assert "--permission-mode" in args["argv"] and "auto" in args["argv"]
    finally:
        await g.apagar_ordenado(espera=2)
        ev.cerrar()


def test_claude_falso_nuevo(tmp_path):
    asyncio.run(_claude_nuevo(_guardian(tmp_path), tmp_path))


async def _confianza(g: Guardian, tmp_path: Path, *, con_dialogo: bool) -> str:
    if con_dialogo:
        (tmp_path / ".falso_confianza").write_text("0.2")
    ev = _EsperaEvento()
    ev.enganchar(g)
    try:
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
        sid = res["sesion_id"]
        if g._cwd_confiable(str(tmp_path)):
            await asyncio.wait_for(g._sesiones[sid].listo.wait(), 8.0)
            assert g._sesiones[sid].estado == "idle"
        else:
            ev_est = await ev.uno("estado", sesion=sid)
            assert ev_est["estado"] == "blocked"
            assert g.proceso(sid)["es_claude"]
        return sid
    finally:
        await g.apagar_ordenado(espera=2)
        ev.cerrar()


def test_confianza_cwd_confiable(tmp_path):
    asyncio.run(_confianza(_guardian(tmp_path), tmp_path, con_dialogo=True))


def test_confianza_cwd_no_confiable(tmp_path):
    asyncio.run(
        _confianza(_guardian(tmp_path, cwd_confiable=lambda c: False), tmp_path, con_dialogo=True)
    )


async def _mandar_prompt(g: Guardian, tmp_path: Path) -> None:
    ev = _EsperaEvento()
    ev.enganchar(g)
    try:
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
        sid = res["sesion_id"]
        await asyncio.wait_for(g._sesiones[sid].listo.wait(), 8.0)
        await g.mandar_prompt(sid, "hola mundo")
        await ev.hasta_leer(g, sid, "● respuesta a: hola mundo")
    finally:
        await g.apagar_ordenado(espera=2)
        ev.cerrar()


def test_mandar_prompt(tmp_path):
    asyncio.run(_mandar_prompt(_guardian(tmp_path), tmp_path))


async def _retomar(g1: Guardian, tmp_path: Path, reg: Registro) -> None:
    import shutil

    esp = await g1.crear_espacio("e", str(tmp_path))
    res_c = await g1.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
    sid_claude = res_c["sesion_id"]
    await asyncio.wait_for(g1._sesiones[sid_claude].listo.wait(), 8.0)
    uuid_claude = g1._registro.sesiones[sid_claude].claude_session_id

    borrado = tmp_path / "borrado"
    borrado.mkdir()
    res_p = await g1.crear_linea(esp["espacio_id"], "perd", str(borrado), programa="claude")
    sid_p = res_p["sesion_id"]
    await asyncio.wait_for(g1._sesiones[sid_p].listo.wait(), 8.0)

    await g1.apagar_ordenado(espera=2)

    g2 = _guardian(tmp_path, registro=reg)
    await g2.retomar()
    await asyncio.wait_for(g2._sesiones[sid_claude].listo.wait(), 10.0)
    args = json.loads((tmp_path / ".falso_args.json").read_text())
    assert "--resume" in args["argv"]
    assert uuid_claude in args["argv"]
    assert sid_claude in g2._sesiones
    await g2.apagar_ordenado(espera=2)

    shutil.rmtree(borrado)
    g3 = _guardian(tmp_path, registro=reg)
    await g3.retomar()
    assert g3._sesiones[sid_p].estado == "perdida"
    await g3.apagar_ordenado(espera=2)

    (tmp_path / ".falso_muere").write_text("1")
    g4 = _guardian(tmp_path, registro=reg)
    ev = _EsperaEvento()
    ev.enganchar(g4)
    await g4.retomar()
    await ev.uno("termino", sesion=sid_claude, timeout=8.0)
    assert g4._sesiones[sid_claude].estado == "perdida"
    await g4.apagar_ordenado(espera=2)
    ev.cerrar()


def test_retomar(tmp_path):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g1 = _guardian(tmp_path, registro=reg)
        await _retomar(g1, tmp_path, reg)

    asyncio.run(run())


async def _apagar_sin_vivos(g: Guardian, tmp_path: Path) -> None:
    esp = await g.crear_espacio("e", str(tmp_path))
    sid = esp["sesion_id"]
    pid = g.proceso(sid)["shell_pid"]
    await g.apagar_ordenado(espera=2)
    if pid:
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)


def test_apagar_ordenado(tmp_path):
    asyncio.run(_apagar_sin_vivos(_guardian(tmp_path), tmp_path))


def test_teclas_invalido_y_no_existe(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        try:
            esp = await g.crear_espacio("e", str(tmp_path))
            sid = esp["sesion_id"]
            await asyncio.wait_for(g._sesiones[sid].listo.wait(), 2.0)
        except Exception:
            pass
        with pytest.raises(ErrorProtocolo) as exc:
            g.teclas("g999:p999", ["enter"])
        assert exc.value.codigo == NO_EXISTE
        esp = await g.crear_espacio("e2", str(tmp_path))
        sid = esp["sesion_id"]
        with pytest.raises(ErrorProtocolo) as exc2:
            g.teclas(sid, ["f2"])
        assert exc2.value.codigo == INVALIDO
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_foto_no_existe(tmp_path):
    g = _guardian(tmp_path)
    with pytest.raises(ErrorProtocolo) as exc:
        g.foto("g999:p999")
    assert exc.value.codigo == NO_EXISTE
    asyncio.run(g.apagar_ordenado(espera=2))


async def _tablero_listo(g: Guardian, tmp_path: Path) -> None:
    ev = _EsperaEvento()
    ev.enganchar(g)
    try:
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "claude", str(tmp_path), programa="claude")
        sid = res["sesion_id"]

        def _ses() -> dict:
            return next(s for s in g.tablero()["sesiones"] if s["id"] == sid)

        assert _ses()["listo"] is False
        await asyncio.wait_for(g._sesiones[sid].listo.wait(), 8.0)
        assert _ses()["listo"] is True
        ev_est = await ev.uno("estado", sesion=sid)
        assert ev_est["estado"] == g._sesiones[sid].estado
    finally:
        await g.apagar_ordenado(espera=2)
        ev.cerrar()


def test_tablero_expone_listo(tmp_path):
    asyncio.run(_tablero_listo(_guardian(tmp_path), tmp_path))


def _modo_en(argv: list[str]) -> str:
    return argv[argv.index("--permission-mode") + 1]


def test_arrancar_claude_con_modo_lo_persiste_y_lo_usa_al_retomar(tmp_path):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g1 = _guardian(tmp_path, registro=reg)
        esp = await g1.crear_espacio("e", str(tmp_path))
        sid = esp["sesion_id"]
        res = await g1.arrancar_claude(sid, "pedida", modo="default")
        assert res["modo"] == "default"
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert _modo_en(args["argv"]) == "default"
        assert reg.sesiones[sid].modo_permisos == "default"
        await g1.apagar_ordenado(espera=2)

        g2 = _guardian(tmp_path, registro=reg)
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert "--resume" in args["argv"]
        assert _modo_en(args["argv"]) == "default"
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


@pytest.mark.parametrize("modo", ["auto", "dontAsk", "bypassPermissions"])
def test_arrancar_claude_modo_invalido_no_lanza(tmp_path, modo):
    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(tmp_path))
        sid = esp["sesion_id"]
        with pytest.raises(ErrorProtocolo) as exc:
            await g.arrancar_claude(sid, "x", modo=modo)
        assert exc.value.codigo == INVALIDO
        assert g._registro.sesiones[sid].programa == "shell"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_arrancar_claude_sin_modo_usa_el_global(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.arrancar_claude(esp["sesion_id"], "manual")
        # El global queda escrito en la sesión (no baja sola si después cambia el global).
        assert res["modo"] == "auto"
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert _modo_en(args["argv"]) == "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_modo_endurecido_sigue_a_la_conversacion_al_retomarla_en_otra_sesion(tmp_path):
    """Retomar o mudar una conversación que nació de un pedido ajeno no la devuelve al modo global."""
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        esp = await g.crear_espacio("e", str(tmp_path))
        sid = esp["sesion_id"]
        await g.arrancar_claude(sid, "pedida", modo="plan")
        uid = reg.sesiones[sid].claude_session_id
        await g.apagar_ordenado(espera=2)

        reg2 = Registro(tmp_path / "registro.json")
        reg2.cargar()
        reg2.sesiones.clear()  # sin la sesión original: solo queda la conversación
        g2 = _guardian(tmp_path, registro=reg2)
        esp2 = await g2.crear_espacio("otra", str(tmp_path))
        res = await g2.crear_linea(esp2["espacio_id"], "retomada", str(tmp_path), programa="claude", resume=uid)
        await asyncio.wait_for(g2._sesiones[res["sesion_id"]].listo.wait(), 10.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert "--resume" in args["argv"] and _modo_en(args["argv"]) == "plan"
        assert g2._registro.sesiones[res["sesion_id"]].modo_permisos == "plan"

        esp3 = await g2.crear_espacio("mudada", str(tmp_path))
        out = await g2.arrancar_claude(esp3["sesion_id"], "mudada", resume=uid)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert _modo_en(args["argv"]) == "plan" and out["modo"] == "plan"

        esp4 = await g2.crear_espacio("ajena", str(tmp_path))
        await g2.arrancar_claude(esp4["sesion_id"], "ajena", resume=str(uuid.uuid4()))
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert _modo_en(args["argv"]) == "auto"
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_copiloto_fuera_de_su_carpeta_no_lanza(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz

    monkeypatch.setattr(lz, "CARPETA_COPILOTO", tmp_path / "reunion-copiloto")

    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(tmp_path))
        sid = esp["sesion_id"]
        with pytest.raises(ErrorProtocolo) as exc:
            await g.arrancar_claude(sid, "x", modo="copiloto")
        assert exc.value.codigo == INVALIDO
        assert g._registro.sesiones[sid].programa == "shell"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_copiloto_en_su_carpeta_lanza_con_args_de_solo_lectura_y_los_conserva_al_retomar(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz

    destino = tmp_path / "reunion-copiloto"
    destino.mkdir()
    monkeypatch.setattr(lz, "CARPETA_COPILOTO", destino)
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g1 = _guardian(tmp_path, registro=reg)
        esp = await g1.crear_espacio("e", str(destino))
        sid = esp["sesion_id"]
        res = await g1.arrancar_claude(sid, "copiloto", modo="copiloto")
        assert res["modo"] == "copiloto"
        args = json.loads((destino / ".falso_args.json").read_text())["argv"]
        assert args[args.index("--permission-mode") + 1] == "dontAsk"
        assert args[args.index("--tools") + 1] == "Read,Grep,Glob"
        await g1.apagar_ordenado(espera=2)
        g2 = _guardian(tmp_path, registro=reg)
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        args = json.loads((destino / ".falso_args.json").read_text())["argv"]
        assert "--resume" in args and "--tools" in args
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_resume_de_copiloto_en_otra_carpeta_cae_a_default(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz

    monkeypatch.setattr(lz, "CARPETA_COPILOTO", tmp_path / "reunion-copiloto")
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        esp = await g.crear_espacio("e", str(tmp_path))
        sid = esp["sesion_id"]
        reg.actualizar_sesion(sid, modo_permisos="copiloto")
        await g.arrancar_claude(sid, "x", modo=None)
        args = json.loads((tmp_path / ".falso_args.json").read_text())["argv"]
        assert "--tools" not in args and args[args.index("--permission-mode") + 1] == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_copiloto_lanza_con_add_dir_y_lo_conserva_al_retomar(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz

    destino = tmp_path / "reunion-copiloto"
    destino.mkdir()
    repo = tmp_path / "repo-elegido"
    repo.mkdir()
    monkeypatch.setattr(lz, "CARPETA_COPILOTO", destino)
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g1 = _guardian(tmp_path, registro=reg)
        esp = await g1.crear_espacio("e", str(destino))
        sid = esp["sesion_id"]
        await g1.arrancar_claude(sid, "copiloto", modo="copiloto", dirs_extra=[str(repo), "relativa"])
        args = json.loads((destino / ".falso_args.json").read_text())["argv"]
        assert args[args.index("--add-dir") + 1] == os.path.realpath(repo)
        assert args.count("--add-dir") == 1
        await g1.apagar_ordenado(espera=2)
        g2 = _guardian(tmp_path, registro=reg)
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        args = json.loads((destino / ".falso_args.json").read_text())["argv"]
        assert "--resume" in args and args[args.index("--add-dir") + 1] == os.path.realpath(repo)
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_dirs_extra_con_otro_modo_se_rechaza(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(tmp_path))
        with pytest.raises(ErrorProtocolo) as exc:
            await g.arrancar_claude(esp["sesion_id"], "x", modo="default", dirs_extra=[str(tmp_path)])
        assert exc.value.codigo == INVALIDO
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_modo_guia_ya_no_existe(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz

    cop = tmp_path / "reunion-copiloto"
    cop.mkdir()
    monkeypatch.setattr(lz, "CARPETA_COPILOTO", cop)

    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(cop))
        sid = esp["sesion_id"]
        with pytest.raises(ErrorProtocolo) as exc:
            await g.arrancar_claude(sid, "x", modo="guia")
        assert exc.value.codigo == INVALIDO and "modo inválido" in str(exc.value)
        assert g._registro.sesiones[sid].programa == "shell"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


class _ProcFalso:
    def __init__(self):
        self.escrito = []
        self.vivo = True

    def escribir(self, datos: bytes) -> None:
        self.escrito.append(datos)


def _guardian_con_proc(tmp_path, monkeypatch):
    g = _guardian(tmp_path)
    proc = _ProcFalso()
    monkeypatch.setattr(g, "_runtime", lambda sid: object())
    monkeypatch.setattr(g, "_exigir_vivo", lambda rt: proc)

    async def sin_espera(_):
        return None

    monkeypatch.setattr("orquestador.guardian.nucleo.asyncio.sleep", sin_espera)
    return g, proc


def test_mandar_prompt_multilinea_va_como_pegado(tmp_path, monkeypatch):
    g, proc = _guardian_con_proc(tmp_path, monkeypatch)
    asyncio.run(g.mandar_prompt("s", "uno\ndos"))
    assert proc.escrito == [b"\x1b[200~uno\ndos\x1b[201~", b"\r"]


def test_mandar_prompt_una_linea_sin_pegado(tmp_path, monkeypatch):
    g, proc = _guardian_con_proc(tmp_path, monkeypatch)
    asyncio.run(g.mandar_prompt("s", "hola"))
    assert proc.escrito == [b"hola", b"\r"]


def test_mandar_prompt_multilinea_no_deja_cerrar_el_pegado(tmp_path, monkeypatch):
    g, proc = _guardian_con_proc(tmp_path, monkeypatch)
    asyncio.run(g.mandar_prompt("s", "a\nb\x1b[201~c"))
    assert proc.escrito[0] == b"\x1b[200~a\nb[201~c\x1b[201~"


def _leer_argv(tmp_path: Path) -> list[str]:
    return json.loads((tmp_path / ".falso_args.json").read_text())["argv"]


async def _claude_default(g: Guardian, tmp_path: Path) -> str:
    sid = (await g.crear_espacio("e", str(tmp_path)))["sesion_id"]
    await g.arrancar_claude(sid, "c", modo="default")
    return sid


def test_subir_a_auto_termina_relanza_con_resume_y_persiste(tmp_path):
    ruta = tmp_path / "registro.json"
    reg = Registro(ruta)

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id
        pid_antes = g._sesiones[sid].proceso.pid
        res = await g.subir_a_auto(sid)
        assert res["modo"] == "auto" and res["relanzado"] is True
        argv = _leer_argv(tmp_path)
        assert argv[argv.index("--resume") + 1] == uid and _modo_en(argv) == "auto"
        assert g._sesiones[sid].proceso.pid != pid_antes
        disco = Registro(ruta)
        disco.cargar()
        assert disco.sesiones[sid].modo_permisos == "auto" and disco.modo_de_claude(uid) == "auto"
        assert disco.sesiones[sid].claude_session_id == uid
        await g.apagar_ordenado(espera=2)
        (tmp_path / ".falso_args.json").unlink()
        g2 = _guardian(tmp_path, registro=disco)
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        assert _modo_en(_leer_argv(tmp_path)) == "auto"
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_idempotente_no_relanza(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        pid = g._sesiones[sid].proceso.pid
        res = await g.subir_a_auto(sid)
        assert res == {"modo": "auto", "relanzado": False}
        assert g._sesiones[sid].proceso.pid == pid
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


@pytest.mark.parametrize("modo", ["bypassPermissions", "dontAsk", "default", "plan", "acceptEdits"])
def test_subir_a_auto_rechaza_otro_modo(tmp_path, modo):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        pid = g._sesiones[sid].proceso.pid
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid, modo)
        assert exc.value.codigo == INVALIDO
        assert g._sesiones[sid].proceso.pid == pid and g._registro.sesiones[sid].modo_permisos == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_ocupada_si_blocked(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        pid = g._sesiones[sid].proceso.pid
        g._sesiones[sid].estado = "blocked"
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == OCUPADA
        assert g._sesiones[sid].proceso.pid == pid and g._registro.sesiones[sid].modo_permisos == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_ocupada_si_el_titulo_dice_trabajando(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        pid = g._sesiones[sid].proceso.pid
        g._sesiones[sid].pantalla.alimentar("\x1b]0;⠋ Pensando\x07".encode())
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == OCUPADA and g._sesiones[sid].proceso.pid == pid
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_shell_o_interna_invalido(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        shell = (await g.crear_espacio("s", str(tmp_path)))["sesion_id"]
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(shell)
        assert exc.value.codigo == INVALIDO
        sid = await _claude_default(g, tmp_path)
        g._registro.actualizar_sesion(sid, modo_permisos="copiloto")
        g._sesiones[sid].registro = g._registro.sesiones[sid]
        pid = g._sesiones[sid].proceso.pid
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == INVALIDO and g._sesiones[sid].proceso.pid == pid
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto("g99:p1")
        assert exc.value.codigo == NO_EXISTE
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_oserror_conserva_estado(tmp_path, monkeypatch):
    ruta = tmp_path / "registro.json"
    reg = Registro(ruta)

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id

        async def falla(*a, **k):
            raise OSError("no hay pty")

        monkeypatch.setattr("orquestador.guardian.nucleo.ProcesoPty.lanzar", falla)
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE
        assert reg.sesiones[sid].modo_permisos == "default" and reg.sesiones[sid].claude_session_id == uid
        assert reg.modo_de_claude(uid) == "default"
        disco = Registro(ruta)
        disco.cargar()
        assert disco.sesiones[sid].modo_permisos == "default" and disco.modo_de_claude(uid) == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_conversacion_nueva_no_hereda_auto_de_la_sesion(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        # Con global Supervisada se ve que el auto con PIN no viaja a la conversación nueva.
        g._ajustes = AjustesGuardian(**{**g._ajustes.__dict__, "permission_mode": "default"})
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        uid = g._registro.sesiones[sid].claude_session_id
        await g._sesiones[sid].proceso.terminar(((signal.SIGHUP, 1.0), (signal.SIGTERM, 1.0)))
        await g.arrancar_claude(sid, "c")
        assert g._registro.sesiones[sid].claude_session_id != uid
        assert g._registro.sesiones[sid].modo_permisos != "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_retomar_la_misma_conversacion_conserva_auto(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        uid = g._registro.sesiones[sid].claude_session_id
        await g._sesiones[sid].proceso.terminar(((signal.SIGHUP, 1.0), (signal.SIGTERM, 1.0)))
        await g.arrancar_claude(sid, "c", resume=uid)
        assert g._registro.sesiones[sid].modo_permisos == "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def _contar_lanzamientos(monkeypatch, fallos):
    """Cuenta ProcesoPty.lanzar; las llamadas cuyo número (desde 1) está en `fallos` levantan RuntimeError."""
    from orquestador.guardian.nucleo import ProcesoPty

    original = ProcesoPty.lanzar
    llamadas = []

    async def lanzar(*a, **k):
        llamadas.append(a[0])
        if len(llamadas) in fallos:
            raise RuntimeError("boom")
        return await original(*a, **k)

    monkeypatch.setattr("orquestador.guardian.nucleo.ProcesoPty.lanzar", lanzar)
    return llamadas


def test_dos_subir_a_auto_concurrentes_relanzan_una_sola_vez(tmp_path, monkeypatch):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        llamadas = _contar_lanzamientos(monkeypatch, set())
        res = await asyncio.gather(g.subir_a_auto(sid), g.subir_a_auto(sid), return_exceptions=True)
        assert len(llamadas) == 1
        errores = [r for r in res if isinstance(r, ErrorProtocolo)]
        assert len(errores) == 1 and errores[0].codigo == OCUPADA
        assert not g._sesiones[sid].elevando
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_con_error_inesperado_vuelve_al_modo_anterior_y_relanza(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id
        llamadas = _contar_lanzamientos(monkeypatch, {1})
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE and "volvió al modo anterior" in exc.value.mensaje
        assert len(llamadas) == 2
        assert reg.sesiones[sid].modo_permisos == "default" and reg.modo_de_claude(uid) == "default"
        argv = llamadas[1]
        assert argv[argv.index("--resume") + 1] == uid and _modo_en(argv) == "default"
        assert g._sesiones[sid].proceso is not None and g._sesiones[sid].proceso.vivo
        assert not g._sesiones[sid].elevando
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_si_tampoco_relanza_dice_que_claude_quedo_cerrado(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id
        _contar_lanzamientos(monkeypatch, {1, 2})
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE and "quedó cerrado" in exc.value.mensaje
        assert reg.sesiones[sid].modo_permisos == "default" and reg.modo_de_claude(uid) == "default"
        assert not g._sesiones[sid].elevando
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_retomar_otra_conversacion_no_hereda_auto_de_la_sesion(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        # Con global Supervisada se ve que el auto con PIN no viaja a la conversación nueva.
        g._ajustes = AjustesGuardian(**{**g._ajustes.__dict__, "permission_mode": "default"})
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        await g._sesiones[sid].proceso.terminar(((signal.SIGHUP, 1.0), (signal.SIGTERM, 1.0)))
        otra = str(uuid.uuid4())
        await g.arrancar_claude(sid, "c", resume=otra)
        assert g._registro.sesiones[sid].claude_session_id == otra
        assert g._registro.sesiones[sid].modo_permisos != "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_retomar_otra_conversacion_que_fue_auto_no_arranca_en_auto(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        otra = str(uuid.uuid4())
        g._registro.recordar_modo_claude(otra, "auto")
        await g._sesiones[sid].proceso.terminar(((signal.SIGHUP, 1.0), (signal.SIGTERM, 1.0)))
        await g.arrancar_claude(sid, "c", resume=otra)
        assert g._registro.sesiones[sid].modo_permisos != "auto"
        assert _modo_en(_leer_argv(tmp_path)) != "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def _morir_tras_lanzar(monkeypatch, g, numero):
    """La llamada `numero` (desde 1) a _lanzar_claude lanza bien y el proceso muere enseguida."""
    original = g._lanzar_claude
    n = []

    async def lanzar(rt, **k):
        n.append(1)
        await original(rt, **k)
        if len(n) == numero:
            await rt.proceso.terminar(((signal.SIGKILL, 1.0),))

    monkeypatch.setattr(g, "_lanzar_claude", lanzar)
    return n


def test_subir_a_auto_si_el_relanzado_muere_enseguida_vuelve_al_modo_anterior(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id
        n = _morir_tras_lanzar(monkeypatch, g, 1)
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE and "volvió al modo anterior" in exc.value.mensaje
        assert len(n) == 2
        assert reg.sesiones[sid].modo_permisos == "default" and reg.modo_de_claude(uid) == "default"
        assert g._sesiones[sid].proceso.vivo
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_si_muere_el_relanzado_y_el_rollback_dice_cerrado(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        original = g._lanzar_claude
        n = []

        async def lanzar(rt, **k):
            n.append(1)
            if len(n) == 2:
                raise RuntimeError("boom")
            await original(rt, **k)
            await rt.proceso.terminar(((signal.SIGKILL, 1.0),))

        monkeypatch.setattr(g, "_lanzar_claude", lanzar)
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE and "quedó cerrado" in exc.value.mensaje
        assert reg.sesiones[sid].modo_permisos == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_subir_a_auto_cancelado_al_terminar_restaura_modo_y_relanza(tmp_path, monkeypatch):
    from orquestador.guardian.nucleo import ProcesoPty

    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        uid = reg.sesiones[sid].claude_session_id
        original = ProcesoPty.terminar
        n = []

        async def terminar(self, *a, **k):
            await original(self, *a, **k)
            if not n:
                n.append(1)
                raise asyncio.CancelledError

        monkeypatch.setattr(ProcesoPty, "terminar", terminar)
        with pytest.raises(asyncio.CancelledError):
            await g.subir_a_auto(sid)
        assert reg.sesiones[sid].modo_permisos == "default" and reg.modo_de_claude(uid) == "default"
        assert g._sesiones[sid].proceso is not None and g._sesiones[sid].proceso.vivo
        assert not g._sesiones[sid].elevando
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_rollback_no_se_traga_una_cancelacion_del_relanzamiento(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        original = g._lanzar_claude
        n = []

        async def lanzar(rt, **k):
            n.append(1)
            if len(n) == 1:
                raise RuntimeError("boom")
            raise asyncio.CancelledError

        monkeypatch.setattr(g, "_lanzar_claude", lanzar)
        with pytest.raises(asyncio.CancelledError):
            await g.subir_a_auto(sid)
        assert not g._sesiones[sid].elevando
        monkeypatch.setattr(g, "_lanzar_claude", original)
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_arrancar_claude_y_cerrar_durante_la_elevacion_son_ocupada(tmp_path, monkeypatch):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        original = g._lanzar_claude
        dentro = asyncio.Event()
        seguir = asyncio.Event()

        async def lanzar(rt, **k):
            dentro.set()
            await seguir.wait()
            await original(rt, **k)

        monkeypatch.setattr(g, "_lanzar_claude", lanzar)
        tarea = asyncio.create_task(g.subir_a_auto(sid))
        await dentro.wait()
        with pytest.raises(ErrorProtocolo) as e1:
            await asyncio.wait_for(g.arrancar_claude(sid, "otro", resume=str(uuid.uuid4())), 5)
        assert e1.value.codigo == OCUPADA
        with pytest.raises(ErrorProtocolo) as e2:
            await asyncio.wait_for(g.cerrar(sid), 5)
        assert e2.value.codigo == OCUPADA
        assert sid in g._registro.sesiones
        seguir.set()
        assert (await tarea)["modo"] == "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_crear_linea_claude_resume_de_conversacion_auto_no_arranca_en_auto(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        espacio = (await g.crear_espacio("e", str(tmp_path)))["espacio_id"]
        uid = str(uuid.uuid4())
        g._registro.recordar_modo_claude(uid, "auto")
        res = await g.crear_linea(espacio, "l", str(tmp_path), programa="claude", resume=uid)
        await asyncio.wait_for(g._sesiones[res["sesion_id"]].listo.wait(), 10)
        assert g._registro.sesiones[res["sesion_id"]].modo_permisos != "auto"
        assert _modo_en(_leer_argv(tmp_path)) != "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_shell_arrancar_claude_resume_de_conversacion_auto_no_arranca_en_auto(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = (await g.crear_espacio("e", str(tmp_path)))["sesion_id"]
        uid = str(uuid.uuid4())
        g._registro.recordar_modo_claude(uid, "auto")
        await g.arrancar_claude(sid, "c", resume=uid)
        assert g._registro.sesiones[sid].modo_permisos != "auto"
        assert _modo_en(_leer_argv(tmp_path)) != "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cerrar_marca_cerrando_y_subir_a_auto_responde_ocupada(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        res = await asyncio.gather(g.cerrar(sid), g.subir_a_auto(sid), return_exceptions=True)
        assert res[0] is None
        assert isinstance(res[1], ErrorProtocolo) and res[1].codigo == OCUPADA
        assert sid not in g._sesiones and sid not in g._registro.sesiones
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cerrar_marca_cerrando_y_arrancar_claude_responde_ocupada(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        res = await asyncio.gather(g.cerrar(sid), g.arrancar_claude(sid, "c"), return_exceptions=True)
        assert isinstance(res[1], ErrorProtocolo) and res[1].codigo == OCUPADA
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cerrar_cancelado_a_mitad_no_deja_la_sesion_trabada(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        rt = g._sesiones[sid]
        trabado = asyncio.Event()
        terminar_real = rt.proceso.terminar

        async def terminar_lento(*a, **k):
            await trabado.wait()

        rt.proceso.terminar = terminar_lento
        tarea = asyncio.create_task(g.cerrar(sid))
        await asyncio.sleep(0)
        tarea.cancel()
        with pytest.raises(asyncio.CancelledError):
            await tarea
        assert sid in g._sesiones
        assert g._sesiones[sid].cerrando is False
        rt.proceso.terminar = terminar_real
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cerrar_espacio_bloquea_la_elevacion_de_todas_sus_lineas(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        r = await g.crear_espacio("e", str(tmp_path))
        sid1 = r["sesion_id"]
        await g.arrancar_claude(sid1, "c", modo="default")
        sid2 = (await g.crear_linea(r["espacio_id"], "l2", str(tmp_path), programa="claude"))["sesion_id"]
        await asyncio.wait_for(g._sesiones[sid2].listo.wait(), 10)
        res = await asyncio.gather(g.cerrar(r["espacio_id"]), g.cambiar_modo(sid2, "default"), return_exceptions=True)
        assert res[0] is None
        assert isinstance(res[1], ErrorProtocolo) and res[1].codigo == OCUPADA
        assert not g._sesiones and r["espacio_id"] not in g._registro.espacios
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_elevar_aborta_sin_keyerror_si_la_sesion_se_borro_en_medio(tmp_path, monkeypatch):
    from orquestador.guardian.nucleo import ProcesoPty

    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        rt = g._sesiones[sid]
        original = ProcesoPty.terminar

        async def terminar(self, *a, **k):
            await original(self, *a, **k)
            g._registro.quitar_linea(rt.registro.linea_id)
            del g._sesiones[sid]

        monkeypatch.setattr(ProcesoPty, "terminar", terminar)
        llamadas = _contar_lanzamientos(monkeypatch, set())
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == OCUPADA
        assert not llamadas
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_rollback_cuyo_relanzado_tambien_muere_dice_que_claude_quedo_cerrado(tmp_path, monkeypatch):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        original = g._lanzar_claude

        async def lanzar(rt, **k):
            await original(rt, **k)
            await rt.proceso.terminar(((signal.SIGKILL, 1.0),))

        monkeypatch.setattr(g, "_lanzar_claude", lanzar)
        with pytest.raises(ErrorProtocolo) as exc:
            await g.subir_a_auto(sid)
        assert exc.value.codigo == NO_DISPONIBLE and "quedó cerrado" in exc.value.mensaje
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_el_entorno_real_del_copiloto_lleva_colmena_ayudante_y_el_normal_no(tmp_path, monkeypatch):
    from orquestador.guardian import lanzador as lz
    from orquestador.guardian.nucleo import ProcesoPty

    destino = tmp_path / "reunion-copiloto"
    destino.mkdir()
    monkeypatch.setattr(lz, "CARPETA_COPILOTO", destino)
    original = ProcesoPty.lanzar
    entornos = []

    async def lanzar(*a, **k):
        entornos.append(a[2])
        return await original(*a, **k)

    monkeypatch.setattr("orquestador.guardian.nucleo.ProcesoPty.lanzar", lanzar)
    sids = []

    async def run():
        g = _guardian(tmp_path)
        esp = await g.crear_espacio("e", str(destino))
        sids.append(esp["sesion_id"])
        await g.arrancar_claude(esp["sesion_id"], "copiloto", modo="copiloto")
        otro = await g.crear_espacio("o", str(tmp_path))
        await g.arrancar_claude(otro["sesion_id"], "hola")
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())
    assert [e.get("COLMENA_AYUDANTE") for e in entornos if e["COLMENA_SESION"] == sids[0]][-1] == "copiloto"
    assert not [e for e in entornos if e["COLMENA_SESION"] != sids[0] and "COLMENA_AYUDANTE" in e]


def test_pestana_de_claude_lleva_el_contexto_de_ias_json_y_sin_umbral_nada(tmp_path):
    async def run():
        g = _guardian(tmp_path, contexto=lambda: {"avisa": 40, "compacta": 60})
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
        await asyncio.wait_for(g._sesiones[res["sesion_id"]].listo.wait(), 8.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert args["ctx_env"] == {"COLMENA_CTX_SAVE_PCT": "40", "COLMENA_CTX_WARN_PCT": "60"}
        cfg = json.loads(args["argv"][args["argv"].index("--settings") + 1])
        assert cfg["autoCompactWindow"] == 600_000 and "hooks" in cfg
        assert cfg["env"] == {"COLMENA_CTX_SAVE_PCT": "40", "COLMENA_CTX_WARN_PCT": "60"}
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_pestana_de_claude_sin_umbral_no_cambia_el_lanzamiento(tmp_path):
    async def run():
        g = _guardian(tmp_path, contexto=lambda: {"avisa": None, "compacta": None})
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
        await asyncio.wait_for(g._sesiones[res["sesion_id"]].listo.wait(), 8.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert args["ctx_env"] == {} and not args["argv"][args["argv"].index("--settings") + 1].startswith("{")
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_si_leer_el_contexto_falla_la_pestana_abre_igual(tmp_path):
    def roto():
        raise OSError("ias.json ilegible")

    async def run():
        g = _guardian(tmp_path, contexto=roto)
        esp = await g.crear_espacio("e", str(tmp_path))
        res = await g.crear_linea(esp["espacio_id"], "c", str(tmp_path), programa="claude")
        await asyncio.wait_for(g._sesiones[res["sesion_id"]].listo.wait(), 8.0)
        args = json.loads((tmp_path / ".falso_args.json").read_text())
        assert args["ctx_env"] == {} and not args["argv"][args["argv"].index("--settings") + 1].startswith("{")
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


# --- Selector de autonomía: cambiar_modo entre los tres niveles ---


@pytest.mark.parametrize("nivel", ["acceptEdits", "default"])
def test_cambiar_modo_desde_auto_relanza_con_resume_y_persiste(tmp_path, nivel):
    ruta = tmp_path / "registro.json"
    reg = Registro(ruta)

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        uid = reg.sesiones[sid].claude_session_id
        pid_antes = g._sesiones[sid].proceso.pid
        res = await g.cambiar_modo(sid, nivel)
        assert res["modo"] == nivel and res["relanzado"] is True
        argv = _leer_argv(tmp_path)
        assert argv[argv.index("--resume") + 1] == uid and _modo_en(argv) == nivel
        assert g._sesiones[sid].proceso.pid != pid_antes
        disco = Registro(ruta)
        disco.cargar()
        assert disco.sesiones[sid].modo_permisos == nivel and disco.modo_de_claude(uid) == nivel
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cambiar_modo_a_accept_edits_sobrevive_a_un_reinicio(tmp_path):
    ruta = tmp_path / "registro.json"
    reg = Registro(ruta)

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        await g.cambiar_modo(sid, "acceptEdits")
        await g.apagar_ordenado(espera=2)
        disco = Registro(ruta)
        disco.cargar()
        (tmp_path / ".falso_args.json").unlink()
        g2 = _guardian(tmp_path, registro=disco)
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        assert _modo_en(_leer_argv(tmp_path)) == "acceptEdits"
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cambiar_modo_al_mismo_no_relanza(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        pid = g._sesiones[sid].proceso.pid
        assert await g.cambiar_modo(sid, "default") == {"modo": "default", "relanzado": False}
        assert g._sesiones[sid].proceso.pid == pid
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


@pytest.mark.parametrize("modo", ["bypassPermissions", "dontAsk", "plan", "copiloto", "guia", "manual", "", None, 3])
def test_cambiar_modo_rechaza_lo_que_no_es_un_nivel(tmp_path, modo):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        pid = g._sesiones[sid].proceso.pid
        with pytest.raises(ErrorProtocolo) as exc:
            await g.cambiar_modo(sid, modo)
        assert exc.value.codigo == INVALIDO
        assert g._sesiones[sid].proceso.pid == pid and g._registro.sesiones[sid].modo_permisos == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cambiar_modo_ocupada_si_blocked(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = await _claude_default(g, tmp_path)
        g._sesiones[sid].estado = "blocked"
        with pytest.raises(ErrorProtocolo) as exc:
            await g.cambiar_modo(sid, "acceptEdits")
        assert exc.value.codigo == OCUPADA
        assert g._registro.sesiones[sid].modo_permisos == "default"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cambiar_modo_si_muere_vuelve_al_modo_previo(tmp_path, monkeypatch):
    reg = Registro(tmp_path / "registro.json")

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = await _claude_default(g, tmp_path)
        await g.subir_a_auto(sid)
        uid = reg.sesiones[sid].claude_session_id
        llamadas = _contar_lanzamientos(monkeypatch, {1})
        with pytest.raises(ErrorProtocolo) as exc:
            await g.cambiar_modo(sid, "default")
        assert exc.value.codigo == NO_DISPONIBLE and "volvió al modo anterior" in exc.value.mensaje
        assert reg.sesiones[sid].modo_permisos == "auto" and reg.modo_de_claude(uid) == "auto"
        assert _modo_en(llamadas[1]) == "auto"
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_sesion_nueva_guarda_el_nivel_global_explicito(tmp_path):
    async def run():
        g = _guardian(tmp_path)
        sid = (await g.crear_espacio("e", str(tmp_path)))["sesion_id"]
        await g.arrancar_claude(sid, "c")
        assert g._registro.sesiones[sid].modo_permisos == "auto"
        assert _modo_en(_leer_argv(tmp_path)) == "auto"
        uid = g._registro.sesiones[sid].claude_session_id
        # La conversación no queda marcada como elevada: en otra terminal toma el global.
        assert g._registro.modo_de_claude(uid) is None
        await g.apagar_ordenado(espera=2)

    asyncio.run(run())


def test_cambiar_el_global_no_baja_una_sesion_existente(tmp_path):
    ruta = tmp_path / "registro.json"
    reg = Registro(ruta)

    async def run():
        g = _guardian(tmp_path, registro=reg)
        sid = (await g.crear_espacio("e", str(tmp_path)))["sesion_id"]
        await g.arrancar_claude(sid, "c")
        await g.apagar_ordenado(espera=2)
        disco = Registro(ruta)
        disco.cargar()
        (tmp_path / ".falso_args.json").unlink()
        g2 = _guardian(tmp_path, registro=disco)
        g2._ajustes = AjustesGuardian(**{**g2._ajustes.__dict__, "permission_mode": "acceptEdits"})
        await g2.retomar()
        await asyncio.wait_for(g2._sesiones[sid].listo.wait(), 10.0)
        assert _modo_en(_leer_argv(tmp_path)) == "auto"
        await g2.apagar_ordenado(espera=2)

    asyncio.run(run())
