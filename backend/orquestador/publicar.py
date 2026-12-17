"""`orquestador publicar [--guardian] [--ensayo] [--forzar]`: instala ganchos, compila el front y reinicia los servicios.

Con `--guardian` saca antes una foto de las sesiones que estaban trabajando (`foto_reinicio`) para que Colmena,
al volver, las despierte. Todo es inyectable: nada acá llama a subprocess ni toca el entorno.
"""
import errno
import fcntl
import json
import shlex
from datetime import datetime
from pathlib import Path
from typing import Callable

from . import foto_reinicio
from .almacen import leer_json, private_write

MARCA = "ultima-publicacion.json"
LOCK = "publicar.lock"
MIN_ENTRE_PUBLICACIONES_S = 1200


def _unidad(guardian: bool, foto: Path) -> str:
    """Si el guardián no reinicia, la foto se borra (las sesiones no se cortaron) y igual se reinicia el orquestador."""
    reinicios = ["systemctl --user restart orquestador"]
    if guardian:
        reinicios.insert(0, f"systemctl --user restart colmena-guardian || rm -f {shlex.quote(str(foto))}")
    return "; ".join(reinicios)


def _publicacion_reciente(directorio: Path, ahora: datetime) -> bool:
    datos = leer_json(directorio / MARCA, dict, tragar_oserror=True)
    epoch = (datos or {}).get("epoch")
    if not isinstance(epoch, (int, float)) or isinstance(epoch, bool):
        return False
    return 0 <= ahora.timestamp() - epoch < MIN_ENTRE_PUBLICACIONES_S


def _tomar_lock(directorio: Path):
    """Lock exclusivo no bloqueante: None si otra publicación lo tiene (OSError si no se puede abrir). Se suelta al cerrar el archivo (o al morir)."""
    f = open(directorio / LOCK, "a")
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError as exc:
        f.close()
        if exc.errno in (errno.EWOULDBLOCK, errno.EAGAIN):
            return None
        raise
    return f


def _crudo(ruta: Path) -> bytes | None:
    try:
        return ruta.read_bytes()
    except OSError:
        return None


def _restaurar(ruta: Path, crudo: bytes | None) -> None:
    try:
        if crudo is None:
            ruta.unlink(missing_ok=True)
        else:
            ruta.write_bytes(crudo)
            ruta.chmod(0o600)
    except OSError:
        pass


def _con_fondo(fondo: Callable[[], list | None]) -> list[str]:
    try:
        return list(fondo() or [])
    except Exception:
        return []


def publicar(*, guardian: bool, ensayo: bool, correr: Callable, tablero: Callable[[], dict], directorio,
             cfg, ahora: Callable[[], datetime], imprimir: Callable[[str], None], repo,
             es_interna: Callable[[str], bool] = lambda cwd: False, forzar: bool = False,
             fondo: Callable[[], list | None] = lambda: None) -> int:
    try:
        lock = None if ensayo else _tomar_lock(Path(directorio))
    except OSError as exc:
        imprimir(f"No pude usar el lock de publicación ({exc.strerror or exc}); no hice nada.")
        return 1
    if not ensayo and lock is None:
        imprimir("Ya hay otra publicación en curso; no hice nada.")
        return 1
    try:
        return _publicar(guardian=guardian, ensayo=ensayo, correr=correr, tablero=tablero, directorio=directorio,
                         cfg=cfg, ahora=ahora, imprimir=imprimir, repo=repo, es_interna=es_interna,
                         forzar=forzar, fondo=fondo)
    finally:
        if lock is not None:
            lock.close()


def _publicar(*, guardian, ensayo, correr, tablero, directorio, cfg, ahora, imprimir, repo, es_interna, forzar,
              fondo) -> int:
    repo = Path(repo)
    directorio = Path(directorio)
    rc, rama = correr(["git", "rev-parse", "--abbrev-ref", "HEAD"], repo)
    if rc != 0 or rama.strip() != "main":
        imprimir("Publicar solo se corre desde main; no hice nada.")
        return 1
    rc, sucio = correr(["git", "status", "--porcelain"], repo)
    if rc != 0 or sucio.strip():
        imprimir("Hay cambios sin commitear; no hice nada.")
        return 1
    if not forzar:
        motivos = []
        if foto_reinicio.foto_reciente(directorio, ahora()):
            motivos.append("hay una foto de reinicio reciente")
        if _publicacion_reciente(directorio, ahora()):
            motivos.append("se publicó hace menos de 20 minutos")
        for motivo in motivos:
            if ensayo:
                imprimir(f"[ensayo] {motivo}: una publicación real se negaría.")
        if motivos and not ensayo:
            imprimir(f"No publico: {' y '.join(motivos)}. Si te despertó Colmena tras un reinicio, la publicación "
                     "ya terminó y no hay que volver a publicar. Si Ando quiere publicar de nuevo, lo corre él.")
            return 1

    pasos = [
        (["uv", "run", "--project", "backend", "orquestador", "ganchos", "instalar", "--si"], repo),
        (["npm", "run", "build"], repo / "frontend"),
    ]
    sesiones: list[dict] = []
    if guardian and ensayo:
        try:
            sesiones = foto_reinicio.sesiones_trabajando(tablero(), cfg.protected_workspaces, es_interna,
                                                        _con_fondo(fondo))
            sesiones = foto_reinicio.unir(foto_reinicio.sesiones_pendientes(directorio, ahora()), sesiones)
        except Exception as exc:
            imprimir(f"No pude leer el guardián ({exc}); seguiría sin foto.")
    unidad = _unidad(guardian, directorio / foto_reinicio.ARCHIVO)
    if ensayo:
        for args, cwd in pasos:
            imprimir(f"[ensayo] {' '.join(args)} (en {cwd})")
        imprimir(f"[ensayo] reiniciaría: {unidad}")
        for s in sesiones:
            imprimir(f"[ensayo] despertaría a {s['nombre']} ({s['pane_id']})")
        return 0

    for args, cwd in pasos:
        imprimir(f"Corriendo: {' '.join(args)}")
        rc, _ = correr(args, cwd)
        if rc != 0:
            imprimir(f"Falló `{' '.join(args)}`; no reinicié nada.")
            return 1

    previas: list[dict] = []
    foto_cruda = _crudo(directorio / foto_reinicio.ARCHIVO)
    marca_cruda = _crudo(directorio / MARCA)
    if guardian:
        try:
            sesiones = foto_reinicio.sesiones_trabajando(tablero(), cfg.protected_workspaces, es_interna,
                                                        _con_fondo(fondo))
            previas = foto_reinicio.sesiones_pendientes(directorio, ahora())
            sesiones = foto_reinicio.unir(previas, sesiones)
            foto_reinicio.guardar(directorio, sesiones, ahora())
        except Exception as exc:
            imprimir(f"El guardián no respondió ({exc}); no reinicio para no cortar sesiones sin despertarlas.")
            return 1
    imprimir(f"Reiniciando ({len(sesiones)} sesiones para despertar): {unidad}")
    nombre = f"colmena-publicar-{int(ahora().timestamp())}"
    try:
        private_write(directorio / MARCA, json.dumps({"v": 1, "epoch": int(ahora().timestamp())}))
    except OSError:
        imprimir("No pude dejar la marca de última publicación.")
    try:
        rc, _ = correr(["systemd-run", "--user", "--no-block", "--collect", f"--unit={nombre}", "sh", "-c", unidad], repo)
    except Exception:
        rc = 1
    if rc != 0:
        _restaurar(directorio / MARCA, marca_cruda)
        if guardian:
            _restaurar(directorio / foto_reinicio.ARCHIVO, foto_cruda)
        imprimir("No pude lanzar el reinicio con systemd-run.")
        return 1
    return 0
