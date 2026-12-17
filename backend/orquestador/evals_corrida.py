"""Una corrida aislada de `claude -p` sobre una copia nueva del fixture, con métricas, nota y registro en disco."""
import difflib
import json
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from . import evals_tareas
from .evals_tareas import Salida

MODELO = "claude-opus-5-5"
MAX_TURNOS = 30
VARIABLES_BORRADAS = ("COLMENA_SESION", "HERDR_PANE_ID", "HERDR_TAB_ID", "HERDR_WORKSPACE_ID", "HERDR_SOCKET_PATH",
                      "COLMENA_AYUDANTE")
TIMEOUT_S = 1800
# Lo de Claude Code que hereda este proceso se borra, salvo lo que decide con qué cuenta o proveedor se autentica.
HEREDADAS = re.compile(r"^(CLAUDECODE|CLAUDE_CODE_\w+|ANTHROPIC_\w+)$")
AUTENTICACION = re.compile(r"OAUTH|API_KEY|AUTH_TOKEN|BASE_URL|USE_BEDROCK|USE_VERTEX|USE_FOUNDRY|PROJECT_ID|REGION|PROFILE")
GIT_COPIA = ("-c", "user.name=evals", "-c", "user.email=evals@localhost", "-c", "commit.gpgsign=false",
             "-c", "core.hooksPath=/dev/null")


@dataclass
class Parseado:
    texto: str = ""
    herramientas: list = field(default_factory=list)
    metricas: dict = field(default_factory=dict)
    con_resultado: bool = False


def parsear_stream(stream: str) -> Parseado:
    herramientas: list = []
    result: dict = {}
    for linea in stream.splitlines():
        try:
            ev = json.loads(linea)
        except ValueError:
            continue
        if not isinstance(ev, dict):
            continue
        if ev.get("type") == "assistant":
            for c in (ev.get("message") or {}).get("content") or []:
                if isinstance(c, dict) and c.get("type") == "tool_use":
                    herramientas.append((c.get("name", ""), c.get("input") or {}))
        elif ev.get("type") == "result":
            result = ev
    uso = result.get("usage") or {}
    conteo: dict = {}
    for n, _ in herramientas:
        conteo[n] = conteo.get(n, 0) + 1
    entrada, salida = uso.get("input_tokens", 0), uso.get("output_tokens", 0)
    lectura, creacion = uso.get("cache_read_input_tokens", 0), uso.get("cache_creation_input_tokens", 0)
    metricas = {"costo": result.get("total_cost_usd", 0), "turnos": result.get("num_turns", 0),
                "duracion_ms": result.get("duration_ms", 0), "entrada": entrada, "salida": salida,
                "cache_lectura": lectura, "cache_creacion": creacion, "tokens": entrada + salida + lectura + creacion,
                "agentes": conteo.get("Agent", 0) + conteo.get("Task", 0), "herramientas": conteo}
    return Parseado(str(result.get("result") or ""), herramientas, metricas, bool(result))


def variables_a_borrar(entorno=None) -> list[str]:
    heredadas = [v for v in (os.environ if entorno is None else entorno) if HEREDADAS.match(v) and not AUTENTICACION.search(v)]
    return [*VARIABLES_BORRADAS, *sorted(heredadas)]


VARIABLE_LOCAL = re.compile(r"^[A-Z][A-Z0-9_]*=[A-Za-z0-9_.:/-]*$")


def entorno_local(archivo: Path | None = None) -> list[str]:
    """Variables propias de la máquina para las corridas (`data/evals-entorno.txt`, una `NOMBRE=valor` por línea)."""
    if archivo is None:
        from .config import data_dir
        archivo = data_dir() / "evals-entorno.txt"
    try:
        lineas = archivo.read_text().splitlines()
    except OSError:
        return []
    return [l.strip() for l in lineas if VARIABLE_LOCAL.match(l.strip())]


def comando(claude: str, tarea, kit: Path, xdg: Path) -> list[str]:
    """`env` borra lo heredado de Colmena y de Claude Code y fija lo del aislamiento: no se toca el entorno de este proceso."""
    borrar = [x for v in variables_a_borrar() for x in ("-u", v)]
    fijar = ["COLMENA_TERMINAL=1", f"ANDOKIT_KIT_DIR={kit}", "COLMENA_OBRERA_FONDO=1", f"XDG_RUNTIME_DIR={xdg}", *entorno_local()]
    return ["env", *borrar, *fijar, claude, "-p", tarea.prompt, "--model", MODELO, "--output-format", "stream-json", "--verbose",
            "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--permission-mode", "acceptEdits",
            "--max-turns", str(MAX_TURNOS), "--allowedTools", *tarea.herramientas]


def _diff(base: Path, copia: Path) -> str:
    def archivos(raiz: Path):
        return {p.relative_to(raiz).as_posix(): p for p in raiz.rglob("*")
                if p.is_file() and "__pycache__" not in p.parts and ".git" not in p.parts}
    a, b = archivos(base), archivos(copia)
    partes = []
    for nombre in sorted(a.keys() | b.keys()):
        antes = a[nombre].read_text(errors="replace").splitlines(True) if nombre in a else []
        despues = b[nombre].read_text(errors="replace").splitlines(True) if nombre in b else []
        partes.extend(difflib.unified_diff(antes, despues, f"a/{nombre}", f"b/{nombre}"))
    return "".join(partes)


def _git_propio(copia: Path) -> None:
    """La copia es su propio repo: claude no sube hasta el git real de Colmena."""
    for args in (("init", "-q"), ("add", "-A"), ("commit", "-q", "-m", "fixture")):
        subprocess.run(["git", *GIT_COPIA, *args], cwd=copia, check=True, capture_output=True)


def correr_una(*, tarea, condicion: str, kit: Path, rep: int, destino: Path, claude: str, fixture: Path, xdg: Path,
               trabajo: Path | None = None) -> dict:
    """La copia de trabajo va a `trabajo` (fuera del repo; un temporal propio si no se da); en `destino` quedan solo los registros."""
    destino = Path(destino)
    destino.mkdir(parents=True, exist_ok=True)
    propio = trabajo is None
    raiz = Path(tempfile.mkdtemp(prefix="evals-copia-")) if propio else Path(trabajo)
    try:
        return _correr(tarea, condicion, kit, rep, destino, claude, fixture, xdg, raiz / f"{condicion}-{tarea.id}-{rep}" / "copia")
    finally:
        if propio:
            shutil.rmtree(raiz, ignore_errors=True)
        else:
            shutil.rmtree(raiz / f"{condicion}-{tarea.id}-{rep}", ignore_errors=True)


def _correr(tarea, condicion, kit, rep, destino, claude, fixture, xdg, copia: Path) -> dict:
    shutil.rmtree(copia.parent, ignore_errors=True)
    copia.parent.mkdir(parents=True)
    shutil.copytree(fixture, copia, ignore=shutil.ignore_patterns("__pycache__"))
    evals_tareas.sembrar(tarea.id, copia)
    with tempfile.TemporaryDirectory() as t:
        base = Path(t) / "base"
        shutil.copytree(copia, base)
        _git_propio(copia)
        Path(xdg).mkdir(parents=True, exist_ok=True)
        Path(xdg).chmod(0o700)
        (destino / "prompt.txt").write_text(tarea.prompt)
        error = ""
        try:
            r = subprocess.run(comando(claude, tarea, kit, xdg), cwd=copia, capture_output=True, text=True, timeout=TIMEOUT_S)
            stream, stderr = r.stdout, r.stderr
        except (OSError, subprocess.TimeoutExpired) as exc:
            stream, stderr, error = "", str(exc), f"no corrió claude: {exc}"
        (destino / "stream.jsonl").write_text(stream)
        (destino / "stderr.txt").write_text(stderr)
        p = parsear_stream(stream)
        if not error and not p.texto:
            error = "claude no devolvió un resultado"
        if not p.con_resultado:
            criterios = dict.fromkeys(tarea.criterios, 0)
            error = error or "claude no devolvió un resultado"
        else:
            try:
                criterios = evals_tareas.corregir(tarea.id, Salida(p.texto, p.herramientas, copia, Path(fixture),
                                                                    evals_tareas.lib_bloques(kit)))
            except Exception as exc:
                criterios = dict.fromkeys(tarea.criterios, 0)
                error = f"el grader falló ({type(exc).__name__}): {exc}"
        (destino / "diff.patch").write_text(_diff(base, copia))
    ok, total = evals_tareas.puntaje(criterios)
    (destino / "grade.json").write_text(json.dumps({"criterios": criterios, "ok": ok, "total": total, "error": error},
                                                   ensure_ascii=False, indent=1))
    (destino / "metricas.json").write_text(json.dumps(p.metricas, ensure_ascii=False, indent=1))
    return {"cond": condicion, "tarea": tarea.id, "rep": rep, "ok": ok, "total": total, "error": error,
            **{k: p.metricas[k] for k in ("costo", "tokens", "turnos", "duracion_ms", "agentes")}}
