"""Los planes, specs e investigaciones de trabajo no se commitean: el historial de git es el archivo."""
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PROHIBIDAS = ("docs/plans", "docs/specs", "docs/research", "docs/superpowers", "docs/interno/briefs", "docs/interno/entropia")


def _trackeados(carpeta: str) -> list[str]:
    r = subprocess.run(["git", "ls-files", "--", carpeta], cwd=REPO, capture_output=True, text=True, check=True)
    return r.stdout.split()


def test_no_hay_carpetas_de_planes_trackeadas():
    encontrados = [f for c in PROHIBIDAS for f in _trackeados(c)]
    assert not encontrados, f"planes/specs commiteados (dejalos fuera de git): {encontrados[:5]}"


def test_gitignore_frena_las_carpetas_de_planes():
    for c in ("docs/plans", "docs/specs", "docs/research", "docs/superpowers"):
        r = subprocess.run(["git", "check-ignore", "-q", f"{c}/x.md"], cwd=REPO)
        assert r.returncode == 0, f"{c}/ no está en .gitignore"
