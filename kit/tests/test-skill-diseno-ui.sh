#!/bin/bash
# La skill diseno-ui: entrada propia, fuentes intactas con licencia y procedencia fijada, sin nada ejecutable.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$HERE/../skills/diseno-ui"

python3 -I - "$SKILL_DIR" <<'EOF'
import os, re, sys

base = sys.argv[1]
fuentes = os.path.join(base, "fuentes")
fallas = []

def leer(ruta):
    try:
        return open(ruta, encoding="utf-8").read()
    except OSError as e:
        fallas.append(f"no se puede leer {os.path.relpath(ruta, base)}: {e}")
        return ""

skill = leer(os.path.join(base, "SKILL.md"))
m = re.match(r"---\n(.*?)\n---\n", skill, re.S)
if not m:
    fallas.append("SKILL.md sin frontmatter")
else:
    fm = m.group(1)
    if not re.search(r"^name: diseno-ui$", fm, re.M):
        fallas.append("SKILL.md: falta 'name: diseno-ui'")
    d = re.search(r"^description: (.+)$", fm, re.M)
    if not d or len(d.group(1).strip()) < 40:
        fallas.append("SKILL.md: falta una description útil")

# La adaptación al iPhone y a Vue está en la entrada.
for clave in ("safe-area-inset", "(hover: hover)", "dvh", "<Transition", "touch-action"):
    if clave not in skill:
        fallas.append(f"SKILL.md no menciona {clave}")

# Cada archivo de fuentes que la entrada nombra existe.
for ref in sorted(set(re.findall(r"fuentes/[\w./-]+\.md", skill))):
    if not os.path.isfile(os.path.join(base, ref)):
        fallas.append(f"SKILL.md apunta a {ref}, que no existe")

origen = leer(os.path.join(base, "ORIGEN.md"))
dirs = sorted(d for d in os.listdir(fuentes) if os.path.isdir(os.path.join(fuentes, d))) if os.path.isdir(fuentes) else []
if len(dirs) != 6:
    fallas.append(f"se esperaban 6 fuentes, hay {len(dirs)}")
for d in dirs:
    lic = leer(os.path.join(fuentes, d, "LICENSE"))
    if d == "impeccable":
        if "Apache License" not in lic[:200] or "Version 2.0" not in lic[:200]:
            fallas.append(f"fuentes/{d}: LICENSE ausente o no Apache-2.0")
        if not os.path.isfile(os.path.join(fuentes, d, "NOTICE.md")):
            fallas.append(f"fuentes/{d}: falta NOTICE.md (Apache-2.0)")
    elif not lic.startswith("MIT License"):
        fallas.append(f"fuentes/{d}: LICENSE ausente o no MIT")
    if f"fuentes/{d}" not in origen:
        fallas.append(f"ORIGEN.md no documenta fuentes/{d}")
    if f"fuentes/{d}" not in skill:
        fallas.append(f"SKILL.md no dice cuándo leer fuentes/{d}")
if len(set(re.findall(r"\b[0-9a-f]{40}\b", origen))) < 5:
    fallas.append("ORIGEN.md: faltan los 5 commits fijados (sha de 40)")

# Los escritos propios existen y la entrada los enruta.
for propio in ("control-anti-slop.md", "momentos.md"):
    if not os.path.isfile(os.path.join(base, propio)):
        fallas.append(f"falta {propio}")
    if propio not in skill:
        fallas.append(f"SKILL.md no enruta {propio}")
if "SIEMPRE" not in skill or "control-anti-slop.md" not in skill.split("## Cierre")[-1]:
    fallas.append("SKILL.md: el Cierre no pasa control-anti-slop.md")
# El resumen propio de Taste existe, acredita la fuente y está enrutado.
resumen = leer(os.path.join(base, "taste-resumen.md"))
for clave in ("github.com/Leonxlnx/taste-skill", "MIT", "952435f63acece7d2fcb4b4d3c1786c1c43603e0"):
    if clave not in resumen:
        fallas.append(f"taste-resumen.md no acredita {clave}")
if "taste-resumen.md" not in skill:
    fallas.append("SKILL.md no enruta taste-resumen.md")

# Contenido de los escritos propios.
control = leer(os.path.join(base, "control-anti-slop.md"))
for clave in ("1440", "1024", "768", "390", "Hasta 3 vueltas", "## 1. Seis preguntas de cierre"):
    if clave not in control:
        fallas.append(f"control-anti-slop.md no dice {clave}")
preguntas = re.findall(r"^\d\. \*\*", control, re.M)
if len(preguntas) != 6:
    fallas.append(f"control-anti-slop.md: se esperaban 6 preguntas, hay {len(preguntas)}")
momentos = leer(os.path.join(base, "momentos.md"))
for clave in ("prefers-reduced-motion", "--spring", "--ease", "1600 ms"):
    if clave not in momentos:
        fallas.append(f"momentos.md no dice {clave}")

# La tabla de traducción no se corta con una línea en blanco.
if re.search(r"\|\n\n\|", skill):
    fallas.append("SKILL.md: hay una línea en blanco dentro de una tabla")

antipatrones = os.path.join(fuentes, "impeccable", "antipatterns.json")
if not os.path.isfile(antipatrones):
    fallas.append("falta fuentes/impeccable/antipatterns.json")

# Ningún SKILL.md anidado (se cargaría como skill suelta) ni nada ejecutable.
for raiz, _, archivos in os.walk(base):
    for a in archivos:
        ruta = os.path.join(raiz, a)
        rel = os.path.relpath(ruta, base)
        if a == "SKILL.md" and raiz != base:
            fallas.append(f"{rel}: SKILL.md anidado")
        if not (a.endswith(".md") or a == "LICENSE" or rel == "fuentes/impeccable/antipatterns.json"):
            fallas.append(f"{rel}: solo se admiten .md, LICENSE y el catálogo antipatterns.json")
        if os.access(ruta, os.X_OK):
            fallas.append(f"{rel}: es ejecutable")

if fallas:
    for f in fallas:
        print(f"FAIL {f}")
    sys.exit(1)
print("OK skill diseno-ui")
EOF
