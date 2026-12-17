"""Piso fijo: un heredoc de Python con asignaciones no es «opaco» (falso positivo que trabó a Ando)."""
import pytest

from orquestador.ganchos.permisos_piso import evaluar_bash

HEREDOC = "cd /repo && python3 -I - <<'EOF'\n{cuerpo}\nEOF"


@pytest.mark.parametrize(
    "cuerpo",
    [
        'from pathlib import Path\np = Path("x")\nt = p.read_text()\np.write_text(t)',
        "t=p.read_text()",
        "print('a'); x=1",
        "import json\nd = json.loads(open('a').read())\nprint(d)",
    ],
)
def test_heredoc_python_comun_no_pregunta(cuerpo: str) -> None:
    assert evaluar_bash(HEREDOC.format(cuerpo=cuerpo)) is None


@pytest.mark.parametrize(
    "cuerpo",
    [
        "import subprocess\nsubprocess.run('git push', shell=True)",
        "import os\nos.system('git push origin main')",
        "import urllib.request\nurllib.request.urlopen('https://ejemplo.com/x')",
    ],
)
def test_heredoc_python_con_push_o_red_sigue_preguntando(cuerpo: str) -> None:
    assert evaluar_bash(HEREDOC.format(cuerpo=cuerpo)) is not None


def test_glab_como_nombre_de_parametro_no_pregunta():
    comando = "python3 - <<'EOF'\nb='''def test_x(svc, glab):\n    glab.mine[0] = mr(7, 1)\n'''\nprint(b)\nEOF"
    assert evaluar_bash(comando) is None


def test_git_como_nombre_de_parametro_no_pregunta():
    assert evaluar_bash("python3 - <<'EOF'\nb='def f(repo, git): pass'\nEOF") is None


def test_glab_mr_merge_en_lista_de_codigo_sigue_preguntando():
    assert evaluar_bash("python3 - <<'EOF'\nimport subprocess\nsubprocess.run(['glab', 'mr', 'merge', '7'])\nEOF") is not None
