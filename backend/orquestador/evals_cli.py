"""`orquestador evals preparar|correr|comparar`: mide cambios del harness contra tareas fijas (ver evals_tareas)."""
import argparse
import hashlib
import json
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from . import evals_corrida, evals_tareas

REPO = Path(__file__).resolve().parents[2]
FIXTURE = REPO / "evals" / "fixture"
PARALELO_MAX = 3
COSTO_SUPUESTO = 0.30
UMBRAL_COSTO = 0.10
NOMBRE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")
REGLA = (
    "Regla de decisión (preregistrada): B se queda si su éxito total es mayor o igual al de A, ninguna tarea baja más de 1 "
    "criterio en promedio y su costo medio no sube más del 10%. Con el mismo éxito, gana B solo si el costo baja. "
    "Todo lo demás: se queda A."
)


class ErrorEvals(Exception):
    pass


AVISO_TRABAJO = (
    "AVISO: kit/reglas/trabajo difiere entre las condiciones ({nombres}) y esa parte NO se mide: Claude carga las reglas de "
    "trabajo desde ~/.claude/rules (las del kit instalado), así que todas las condiciones corren con las mismas. Solo se "
    "mide kit/reglas/colmena y los ganchos que lee ANDOKIT_KIT_DIR."
)


def _huella_trabajo(kit: Path) -> str:
    raiz = Path(kit) / "reglas" / "trabajo"
    h = hashlib.sha256()
    for f in sorted(p for p in raiz.rglob("*") if p.is_file()) if raiz.is_dir() else []:
        h.update(f.relative_to(raiz).as_posix().encode() + b"\0" + f.read_bytes() + b"\0")
    return h.hexdigest()


def aviso_reglas_trabajo(base: Path, nombres: list[str]) -> str | None:
    """El texto de aviso si reglas/trabajo no es igual en todas las condiciones nombradas; None si es igual."""
    huellas = {n: _huella_trabajo(Path(base) / "condiciones" / n / "kit") for n in nombres}
    return AVISO_TRABAJO.format(nombres=", ".join(nombres)) if len(set(huellas.values())) > 1 else None


def _git(repo: Path, *args: str) -> bytes:
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True)
    if r.returncode != 0:
        raise ErrorEvals(f"git {' '.join(args)}: {r.stderr.decode(errors='replace').strip()}")
    return r.stdout


def _extraer_ref(repo: Path, ref: str, destino: Path) -> None:
    """Escribe kit/ tal como está en `ref` sin tocar el worktree (git ls-tree + cat-file)."""
    listado = _git(repo, "ls-tree", "-r", "-z", ref, "--", "kit")
    if not listado:
        raise ErrorEvals(f"{ref} no tiene carpeta kit/")
    for entrada in listado.split(b"\0"):
        if not entrada:
            continue
        meta, _, ruta = entrada.decode().partition("\t")
        modo, _, sha = meta.split()
        blob = _git(repo, "cat-file", "blob", sha)
        archivo = destino / Path(ruta).relative_to("kit")
        archivo.parent.mkdir(parents=True, exist_ok=True)
        if modo == "120000":
            archivo.symlink_to(blob.decode())
        else:
            archivo.write_bytes(blob)
            archivo.chmod(0o755 if modo == "100755" else 0o644)


def preparar(base: Path, *, nombre: str, repo: Path | None = None, ref: str | None = None, dir: Path | None = None) -> Path:
    if not NOMBRE.match(nombre):
        raise ErrorEvals(f"Nombre de condición inválido: {nombre!r} (letras, números, punto, guion).")
    if (ref is None) == (dir is None):
        raise ErrorEvals("Indicá --ref o --dir (uno solo).")
    kit = Path(base) / "condiciones" / nombre / "kit"
    if kit.exists():
        raise ErrorEvals(f"La condición {nombre} ya existe; borrala a mano si querés rehacerla.")
    if dir is not None and not Path(dir).is_dir():
        raise ErrorEvals(f"No existe la carpeta {dir}.")
    kit.parent.mkdir(parents=True, exist_ok=True)
    try:
        if ref is not None:
            _extraer_ref(Path(repo or REPO), ref, kit)
        else:
            shutil.copytree(dir, kit, symlinks=True)
    except Exception:
        shutil.rmtree(kit.parent, ignore_errors=True)
        raise
    return kit


def plan_corridas(condiciones: list[str], tareas: list[str], reps: int, seed: int) -> list[tuple[str, str, int]]:
    todas = [(c, t, r) for r in range(1, reps + 1) for t in tareas for c in condiciones]
    random.Random(seed).shuffle(todas)
    return todas


def _id(c, t, r) -> str:
    return f"{c}-{t}-{r}"


def _costo_historico(base: Path) -> tuple[float, bool]:
    costos = []
    for f in (Path(base) / "corridas").glob("*/resumen.jsonl"):
        for linea in f.read_text().splitlines():
            try:
                costos.append(float(json.loads(linea)["costo"]))
            except (ValueError, KeyError, TypeError):
                pass
    costos = [c for c in costos if c > 0]
    return (sum(costos) / len(costos), True) if costos else (COSTO_SUPUESTO, False)


def _correr(args, base: Path) -> int:
    condiciones = [c for c in args.condiciones.split(",") if c]
    tareas = [t for t in args.tareas.split(",") if t] if args.tareas else list(evals_tareas.TAREAS)
    if not condiciones:
        raise ErrorEvals("Falta --condiciones (ej. A,B).")
    for c in condiciones:
        if not (Path(base) / "condiciones" / c / "kit").is_dir():
            raise ErrorEvals(f"No existe la condición {c}: preparala con `orquestador evals preparar`.")
    desconocidas = [t for t in tareas if t not in evals_tareas.TAREAS]
    if desconocidas:
        raise ErrorEvals(f"Tareas desconocidas: {', '.join(desconocidas)}.")
    if args.marca is not None and not NOMBRE.match(args.marca):
        raise ErrorEvals(f"Marca inválida: {args.marca!r} (letras, números, punto, guion).")
    aviso = aviso_reglas_trabajo(Path(base), condiciones)
    if aviso:
        print(aviso, file=sys.stderr)
    seed = args.seed if args.seed is not None else random.SystemRandom().randrange(2**31)
    orden = plan_corridas(condiciones, tareas, args.reps, seed)
    paralelo = max(1, min(args.paralelo, PARALELO_MAX))
    if args.ensayo:
        costo, historico = _costo_historico(base)
        print(f"[ensayo] seed {seed}; {len(orden)} corridas, paralelo {paralelo}; no llamo a claude.")
        for c, t, r in orden:
            print(f"[ensayo] {_id(c, t, r)}")
        origen = "media de corridas anteriores" if historico else "supuesto sin historial"
        print(f"[ensayo] costo estimado: {costo * len(orden):.2f} USD ({costo:.2f} por corrida, {origen}).")
        return 0
    marca = args.marca or datetime.now().strftime("%Y%m%d-%H%M%S")
    tanda = Path(base) / "corridas" / marca
    if tanda.exists():
        raise ErrorEvals(f"La tanda {marca} ya existe.")
    tanda.mkdir(parents=True)
    (tanda / "tanda.json").write_text(json.dumps(
        {"marca": marca, "seed": seed, "condiciones": condiciones, "tareas": tareas, "reps": args.reps, "paralelo": paralelo,
         "claude": args.claude, "orden": [_id(*o) for o in orden], "reglas_trabajo_medidas": aviso is None},
        ensure_ascii=False, indent=1))
    lock = threading.Lock()
    trabajo = Path(tempfile.mkdtemp(prefix="evals-trabajo-"))

    def una(item):
        c, t, r = item
        xdg = tempfile.mkdtemp(prefix="evals-xdg-")
        try:
            fila = evals_corrida.correr_una(
                tarea=evals_tareas.TAREAS[t], condicion=c, kit=Path(base) / "condiciones" / c / "kit", rep=r,
                destino=tanda / _id(c, t, r), claude=args.claude, fixture=FIXTURE, xdg=Path(xdg), trabajo=trabajo)
        except Exception as exc:
            fila = {"cond": c, "tarea": t, "rep": r, "ok": 0, "total": len(evals_tareas.TAREAS[t].criterios), "error": str(exc), "costo": 0, "tokens": 0,
                    "turnos": 0, "duracion_ms": 0, "agentes": 0}
        finally:
            shutil.rmtree(xdg, ignore_errors=True)
        with lock:
            with open(tanda / "resumen.jsonl", "a") as f:
                f.write(json.dumps(fila, ensure_ascii=False) + "\n")
            print(f"{_id(c, t, r)}: {fila['ok']}/{fila['total']} costo {fila['costo']:.3f}" + (f" ERROR {fila['error']}" if fila.get("error") else ""))
        return fila

    try:
        with ThreadPoolExecutor(max_workers=paralelo) as pool:
            list(pool.map(una, orden))
    finally:
        shutil.rmtree(trabajo, ignore_errors=True)
    print(f"Tanda {marca} lista en {tanda}. Comparala con: orquestador evals comparar {marca}")
    return 0


def _media(valores) -> float:
    valores = list(valores)
    return sum(valores) / len(valores) if valores else 0.0


def _exito(filas) -> float:
    return _media(f["ok"] / f["total"] if f["total"] else 0.0 for f in filas)


def veredicto(filas: list[dict], a: str, b: str) -> tuple[str, str]:
    fa, fb = [f for f in filas if f["cond"] == a], [f for f in filas if f["cond"] == b]
    ea, eb = _exito(fa), _exito(fb)
    ca, cb = _media(f["costo"] for f in fa), _media(f["costo"] for f in fb)
    cambio = (cb - ca) / ca if ca else 0.0
    peor = []
    for t in sorted({f["tarea"] for f in filas}):
        ma = _media(f["ok"] for f in fa if f["tarea"] == t)
        mb = _media(f["ok"] for f in fb if f["tarea"] == t)
        if ma - mb > 1:
            peor.append(f"{t} baja {ma - mb:.1f} criterios")
    if eb < ea - 1e-9:
        res, motivo = a, f"el éxito de {b} ({eb:.0%}) es menor al de {a} ({ea:.0%})"
    elif peor:
        res, motivo = a, "una tarea baja más de 1 criterio en promedio: " + ", ".join(peor)
    elif cambio > UMBRAL_COSTO:
        res, motivo = a, f"el costo medio de {b} sube {cambio:.0%}"
    elif eb > ea + 1e-9:
        res, motivo = b, f"más éxito ({eb:.0%} contra {ea:.0%}) con costo {cambio:+.0%}"
    elif cambio < 0:
        res, motivo = b, f"mismo éxito ({eb:.0%}) y el costo baja {-cambio:.0%}"
    else:
        res, motivo = a, "mismo éxito y el costo no baja"
    reps = min((sum(1 for f in filas if f["cond"] == c and f["tarea"] == t) for c in (a, b) for t in {f["tarea"] for f in filas}), default=0)
    if reps <= 3 and abs(cambio) < UMBRAL_COSTO:
        motivo += ". Con 3 repeticiones o menos, diferencias de costo menores al 10% son ruido"
    return res, motivo


def _tabla(titulo: str, filas: list[dict]) -> None:
    print(titulo)
    print(f"{'':10} {'éxito':>7} {'costo':>8} {'tokens':>9} {'turnos':>7} {'seg':>6} {'agentes':>8} {'n':>3}")
    print(f"{'':10} {_exito(filas):>7.0%} {_media(f['costo'] for f in filas):>8.3f} {_media(f['tokens'] for f in filas):>9.0f} "
          f"{_media(f['turnos'] for f in filas):>7.1f} {_media(f['duracion_ms'] for f in filas) / 1000:>6.1f} "
          f"{_media(f['agentes'] for f in filas):>8.2f} {len(filas):>3}")


def _comparar(marca: str, base: Path) -> int:
    archivo = Path(base) / "corridas" / marca / "resumen.jsonl"
    if not archivo.is_file():
        raise ErrorEvals(f"No encuentro la tanda {marca} ({archivo}).")
    filas = [json.loads(l) for l in archivo.read_text().splitlines() if l.strip()]
    condiciones = sorted({f["cond"] for f in filas})
    print(f"Tanda {marca}: {len(filas)} corridas, condiciones {', '.join(condiciones)}.")
    for c in condiciones:
        _tabla(f"Condición {c}", [f for f in filas if f["cond"] == c])
    for t in sorted({f["tarea"] for f in filas}):
        for c in condiciones:
            _tabla(f"Tarea {t}, condición {c}", [f for f in filas if f["cond"] == c and f["tarea"] == t])
    print()
    print(REGLA)
    for otra in condiciones[1:]:
        ganadora, motivo = veredicto(filas, condiciones[0], otra)
        print(f"Veredicto {condiciones[0]} contra {otra}: se queda {ganadora}; {motivo}.")
    try:
        medidas = json.loads((archivo.parent / "tanda.json").read_text()).get("reglas_trabajo_medidas", True)
    except (OSError, ValueError):
        medidas = True
    if medidas is False:
        print(AVISO_TRABAJO.format(nombres=", ".join(condiciones)))
    return 0


def main_evals(argv: list[str], base: Path | None = None) -> int:
    p = argparse.ArgumentParser(prog="orquestador evals")
    sub = p.add_subparsers(dest="op", required=True)
    pp = sub.add_parser("preparar", help="extrae el kit/ de un git ref (o una carpeta) como condición")
    pp.add_argument("--ref")
    pp.add_argument("--dir", type=Path)
    pp.add_argument("--nombre", required=True)
    pc = sub.add_parser("correr", help="corre las tareas fijas sobre las condiciones, intercaladas y mezcladas")
    pc.add_argument("--condiciones", required=True, help="nombres separados por coma, ej. A,B")
    pc.add_argument("--reps", type=int, default=3)
    pc.add_argument("--tareas", help="ids separados por coma (por defecto todas)")
    pc.add_argument("--paralelo", type=int, default=PARALELO_MAX, help=f"máximo {PARALELO_MAX}")
    pc.add_argument("--ensayo", action="store_true", help="muestra qué correría y el costo estimado, sin llamar a claude")
    pc.add_argument("--claude", default="claude")
    pc.add_argument("--marca", help="nombre de la tanda (por defecto la fecha y hora)")
    pc.add_argument("--seed", type=int)
    pk = sub.add_parser("comparar", help="tabla por condición y tarea, y el veredicto de la regla preregistrada")
    pk.add_argument("marca")
    args = p.parse_args(argv)
    if base is None:
        from .config import data_dir

        base = data_dir() / "evals"
    try:
        if args.op == "preparar":
            kit = preparar(Path(base), nombre=args.nombre, ref=args.ref, dir=args.dir)
            print(f"Condición {args.nombre} lista en {kit}")
            existentes = sorted(d.name for d in (Path(base) / "condiciones").iterdir() if (d / "kit").is_dir())
            aviso = aviso_reglas_trabajo(Path(base), existentes)
            if aviso:
                print(aviso, file=sys.stderr)
            return 0
        if args.op == "correr":
            return _correr(args, Path(base))
        return _comparar(args.marca, Path(base))
    except ErrorEvals as exc:
        print(str(exc), file=sys.stderr)
        return 1
