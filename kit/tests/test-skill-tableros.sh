#!/bin/bash
# Los ejemplos ```kanban, ```timeline y ```grafico de la skill diagramas respetan el formato que Colmena dibuja
# (frontend/src/lib/kanban.ts, timeline.ts, grafico.ts), con los límites de backend/orquestador/bloques_limites.json.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/../.."
FAIL=0

python3 -I - "$REPO/kit/skills/diagramas/SKILL.md" "$REPO/backend/orquestador/bloques_limites.json" <<'EOF'
import json, math, re, sys

skill_p, lim_p = sys.argv[1:3]
try:
    skill = open(skill_p, encoding="utf-8").read()
    LIM = json.load(open(lim_p, encoding="utf-8"))
except (OSError, ValueError) as e:
    print(f"FAIL no se pueden leer los archivos: {e}")
    sys.exit(1)


def texto(v, requerido):
    if v is None:
        return not requerido
    return isinstance(v, str) and (bool(v.strip()) or not requerido)


def lista(v, lo, hi):
    return isinstance(v, list) and lo <= len(v) <= hi


def kanban(d):
    L = LIM["kanban"]
    if not isinstance(d, dict) or not texto(d.get("titulo"), False) or not lista(d.get("columnas"), 1, L["columnas"]):
        return False
    for c in d["columnas"]:
        if not isinstance(c, dict) or not texto(c.get("nombre"), True) or not lista(c.get("tarjetas", []), 0, L["tarjetas"]):
            return False
        for t in c.get("tarjetas", []):
            if not isinstance(t, dict) or not texto(t.get("texto"), True) or not texto(t.get("detalle"), False):
                return False
    return True


def timeline(d):
    L = LIM["timeline"]
    if not isinstance(d, dict) or not texto(d.get("titulo"), False) or not lista(d.get("hitos"), 1, L["hitos"]):
        return False
    for h in d["hitos"]:
        if not isinstance(h, dict) or not texto(h.get("texto"), True):
            return False
        if not texto(h.get("fecha"), False) or not texto(h.get("detalle"), False):
            return False
        if h.get("estado") is not None and h["estado"] not in L["estados"]:
            return False
    return True


def grafico(d):
    L = LIM["grafico"]
    if not isinstance(d, dict) or d.get("tipo") not in L["tipos"] or not texto(d.get("titulo"), True):
        return False
    torta = d["tipo"] == "torta"
    if not texto(d.get("unidad"), False):
        return False
    et = d.get("etiquetas")
    if not lista(et, 2 if d["tipo"] == "lineas" else 1, L["porciones"] if torta else L["etiquetas"]):
        return False
    if not all(texto(e, True) for e in et):
        return False
    se = d.get("series")
    if not lista(se, 1, 1 if torta else L["series"]):
        return False
    for s in se:
        v = s.get("valores") if isinstance(s, dict) else None
        if not isinstance(v, list) or len(v) != len(et) or not texto(s.get("nombre"), False):
            return False
        if not all(isinstance(n, (int, float)) and not isinstance(n, bool) and math.isfinite(n) and 0 <= n <= L["valor"] for n in v):
            return False
    return not torta or sum(se[0]["valores"]) > 0


VALIDAR = {"kanban": kanban, "timeline": timeline, "grafico": grafico}
fallas = []
vistos = {k: 0 for k in VALIDAR}
tipos_grafico = set()
for tipo, cuerpo in re.findall(r"^```(kanban|timeline|grafico)\n(.*?)\n```", skill, re.S | re.M):
    try:
        d = json.loads(cuerpo)
    except ValueError as e:
        fallas.append(f"ejemplo {tipo}: JSON inválido ({e})")
        continue
    if not VALIDAR[tipo](d):
        fallas.append(f"ejemplo {tipo}: no cumple el formato")
        continue
    vistos[tipo] += 1
    if tipo == "grafico":
        tipos_grafico.add(d["tipo"])

for k, n in vistos.items():
    if n < 1:
        fallas.append(f"la skill no tiene un ejemplo ```{k} válido")
if len(tipos_grafico) < 2:
    fallas.append("los ejemplos ```grafico tienen que mostrar al menos dos tipos")

# El validador detecta lo roto (si no, los ok de arriba no dicen nada).
rotos = [
    ("kanban", {"columnas": []}),
    ("kanban", {"columnas": [{"nombre": "A", "tarjetas": [{"texto": ""}]}]}),
    ("timeline", {"hitos": [{"texto": "a", "estado": "casi"}]}),
    ("grafico", {"tipo": "radar", "titulo": "x", "etiquetas": ["a"], "series": [{"valores": [1]}]}),
    ("grafico", {"tipo": "barras", "titulo": "x", "etiquetas": ["a", "b"], "series": [{"valores": [1]}]}),
    ("grafico", {"tipo": "torta", "titulo": "x", "etiquetas": ["a"], "series": [{"valores": [-1]}]}),
    ("grafico", {"tipo": "barras", "titulo": "x", "etiquetas": ["a"], "series": [{"valores": [1.7e308]}]}),
]
for tipo, d in rotos:
    if VALIDAR[tipo](d):
        fallas.append(f"el validador acepta un {tipo} roto: {json.dumps(d)}")

desc = next((l for l in skill.splitlines() if l.startswith("description:")), "")
for k in VALIDAR:
    if f"```{k}" not in desc:
        fallas.append(f"la descripción de la skill no nombra ```{k}")

for f in fallas:
    print(f"FAIL {f}")
if fallas:
    sys.exit(1)
print(f"ok   ejemplos válidos: {vistos}; gráficos: {sorted(tipos_grafico)}")
EOF
[ $? -eq 0 ] || FAIL=1

# Los mismos ejemplos los acepta el validador del hook Stop (kit/ganchos/lib-bloques.sh).
if command -v jq >/dev/null 2>&1; then
  . "$REPO/kit/ganchos/lib-bloques.sh"
  for tipo in kanban timeline grafico; do
    read -r ok mal < <(bloques_contar "$tipo" < "$REPO/kit/skills/diagramas/SKILL.md")
    if [ "${ok:-0}" -ge 1 ] && [ "${mal:-1}" -eq 0 ]; then echo "ok   hook Stop: ejemplos $tipo válidos ($ok)"
    else echo "FAIL hook Stop: ejemplos $tipo (válidos ${ok:-?}, inválidos ${mal:-?})"; FAIL=1; fi
  done
fi
exit "$FAIL"
