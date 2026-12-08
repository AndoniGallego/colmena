#!/bin/bash
# Presupuesto de las reglas del kit: cuánto texto leen las sesiones y que cada regla siga teniendo su propósito.
# Las de colmena/ llegan juntas a la sesión principal de Colmena; las de trabajo/ a todas las sesiones y subagentes.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

python3 -I - "$HERE/../reglas" <<'EOF'
import sys
from pathlib import Path

reglas = Path(sys.argv[1])
fallas = []


def largo(p: Path) -> int:
    return len(p.read_text(encoding="utf-8"))


colmena = sorted((reglas / "colmena").glob("*.md"))
total = sum(largo(p) for p in colmena)
if not colmena:
    fallas.append("no hay reglas en colmena/")
if total > 9000:
    fallas.append(f"colmena/ suma {total} caracteres (tope 9000)")
print(f"info colmena/: {len(colmena)} reglas, {total} caracteres")

for p in sorted((reglas / "trabajo").glob("*.md")):
    if largo(p) > 1500:
        fallas.append(f"trabajo/{p.name}: {largo(p)} caracteres (tope 1500)")

for rel in ("guia/guia.md", "copiloto/copiloto.md"):
    p = reglas / rel
    if not p.is_file():
        fallas.append(f"falta {rel}")
    elif largo(p) > 3000:
        fallas.append(f"{rel}: {largo(p)} caracteres (tope 3000)")

for p in sorted(reglas.glob("*/*.md")):
    texto = p.read_text(encoding="utf-8")
    nombre = f"{p.parent.name}/{p.name}"
    if "<!-- propósito:" not in texto:
        fallas.append(f"{nombre}: falta <!-- propósito: ... -->")
    if "Si no sabés, aplicala" in texto:
        fallas.append(f"{nombre}: todavía tiene la línea condicional (ahora las entrega el gancho)")

# Prohibiciones de seguridad que no se pierden al podar (archivo relativo a kit/, frase).
NO_SE_PIERDEN = (
    ("reglas/colmena/navegador-colmena.md", "tailscale funnel"),
    ("reglas/colmena/navegador-colmena.md", "contraseña"),
    ("reglas/colmena/navegador-colmena.md", "`frenado`"),
    ("reglas/colmena/colmena-mcp.md", "pedido explícito"),
    ("reglas/colmena/colmena-mcp.md", "Always deliver"),
    ("reglas/colmena/comando-sesion.md", "secreto"),
    ("reglas/colmena/colmena-mcp.md", "colmena_proponer_commit"),
    ("reglas/colmena/colmena-mcp.md", "no commitees ni toques el índice"),
    ("reglas/colmena/navegador-colmena.md", "SSH está cerrado a propósito"),
    ("reglas/colmena/formulario-y-plan.md", "en_curso, hecho, falla u omitido"),
    ("reglas/colmena/formulario-y-plan.md", "hasta 12 pasos"),
    ("reglas/colmena/comando-sesion.md", "motivo obligatorio"),
    ("reglas/colmena/informe-pruebas.md", "detalle 400"),
    ("skills/chrome-colmena/SKILL.md", "No te loguees en servicios externos"),
    ("skills/chrome-colmena/SKILL.md", "Nunca el de Windows"),
    ("skills/colmena-pestana-respaldo/SKILL.md", "Siempre a pedido explícito de Ando"),
    # Quien use claude-in-chrome por cualquier camino pasa antes por chrome-colmena.
    ("reglas/colmena/navegador-colmena.md", "Antes de cualquier herramienta claude-in-chrome, cargá la skill `chrome-colmena`"),
    ("reglas/colmena/navegador-colmena.md", "nunca el navegador de Windows"),
    ("skills/romper-ui/SKILL.md", "skill `chrome-colmena`"),
    ("skills/chrome-colmena/SKILL.md", "antes de la primera herramienta claude-in-chrome, siempre"),
)
for rel, frase in NO_SE_PIERDEN:
    p = reglas.parent / rel
    if not p.is_file() or frase not in p.read_text(encoding="utf-8"):
        fallas.append(f"{rel}: perdió «{frase}»")

for f in fallas:
    print(f"FAIL {f}")
if fallas:
    sys.exit(1)
print("ok   presupuesto de reglas")
EOF
