#!/bin/bash
# Los límites escritos a mano en ganchos/lib-bloques.sh (el gancho se instala suelto y no ve el repo)
# coinciden con backend/orquestador/bloques_limites.json, la fuente única.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/../.."
python3 -I - "$REPO/kit/ganchos/lib-bloques.sh" "$REPO/backend/orquestador/bloques_limites.json" <<'EOF'
import json, re, sys

try:
    src = open(sys.argv[1], encoding="utf-8").read()
    L = json.load(open(sys.argv[2], encoding="utf-8"))
except (OSError, ValueError) as e:
    print(f"FAIL no se pueden leer los archivos: {e}")
    sys.exit(1)


def uno(patron, nombre):
    m = re.findall(patron, src)
    if len(m) != 1:
        print(f"FAIL {nombre}: no encuentro la constante en lib-bloques.sh ({len(m)} coincidencias)")
        sys.exit(1)
    return m[0]


kan, gra = L["kanban"], L["grafico"]
esperado = {
    "kanban columnas": (int(uno(r"\(\.columnas \| bq_n\(1; (\d+)\)\)", "kanban columnas")), kan["columnas"]),
    "kanban tarjetas": (int(uno(r"\.tarjetas \| bq_n\(0; (\d+)\)", "kanban tarjetas")), kan["tarjetas"]),
    "timeline hitos": (int(uno(r"\.hitos \| bq_n\(1; (\d+)\)", "timeline hitos")), L["timeline"]["hitos"]),
    "grafico valor": (int(float(uno(r"<= (1e\d+)\)", "grafico valor"))), gra["valor"]),
    "grafico etiquetas torta": (int(uno(r"if \$torta then (\d+) else \d+ end\)\)\n\s+and all\(\.etiquetas", "etiquetas torta")), gra["porciones"]),
    "grafico etiquetas": (int(uno(r"if \$torta then \d+ else (\d+) end\)\)\n\s+and all\(\.etiquetas", "etiquetas")), gra["etiquetas"]),
    "grafico series torta": (int(uno(r"if \$torta then (\d+) else \d+ end\)\)\n\s+and \(\.etiquetas \| length", "series torta")), 1),
    "grafico series": (int(uno(r"if \$torta then \d+ else (\d+) end\)\)\n\s+and \(\.etiquetas \| length", "series")), gra["series"]),
    "pruebas casos": (int(uno(r"\.casos \| bq_n\(1; (\d+)\)\) and all\(\.casos\[\]; bq_caso", "pruebas casos")), L["pruebas"]["casos"]),
    "pruebas titulo": (int(uno(r"\(\.titulo \| bq_txt and length <= (\d+)\) and \(\.resumen", "pruebas titulo")), L["pruebas"]["titulo"]),
    "pruebas resumen": (int(uno(r"\.resumen \| bq_max\((\d+)\)", "pruebas resumen")), L["pruebas"]["resumen"]),
    "pruebas nombre": (int(uno(r"\.nombre \| bq_txt and length <= (\d+)\)\s+and \(\(\.resultado", "pruebas nombre")), L["pruebas"]["nombre"]),
    "pruebas detalle": (int(uno(r"\.detalle \| bq_max\((\d+)\)", "pruebas detalle")), L["pruebas"]["detalle"]),
    "pruebas evidencia": (int(uno(r"\.evidencia \| bq_max\((\d+)\)", "pruebas evidencia")), L["pruebas"]["evidencia"]),
    "motivo (mensaje del gancho)": (int(uno(r"\.motivo \| bq_excede\((\d+)\)", "motivo porque")), 200),
    "pruebas titulo (mensaje del gancho)": (int(uno(r"\.titulo \| bq_excede\((\d+)\)", "titulo porque")), L["pruebas"]["titulo"]),
    "pruebas resumen (mensaje del gancho)": (int(uno(r"\.resumen \| bq_excede\((\d+)\)", "resumen porque")), L["pruebas"]["resumen"]),
    "pruebas nombre (mensaje del gancho)": (int(uno(r"\.nombre \| bq_excede\((\d+)\)", "nombre porque")), L["pruebas"]["nombre"]),
    "pruebas detalle (mensaje del gancho)": (int(uno(r"\.detalle \| bq_excede\((\d+)\)", "detalle porque")), L["pruebas"]["detalle"]),
    "pruebas evidencia (mensaje del gancho)": (int(uno(r"\.evidencia \| bq_excede\((\d+)\)", "evidencia porque")), L["pruebas"]["evidencia"]),
    "comando largo (mensaje del gancho)": (int(uno(r"\.comando \| bq_excede\((\d+)\)", "comando porque")), L["comando"]["largo"]),
    "comando largo": (int(uno(r"length >= 1 and length <= (\d+) and test", "comando largo")), L["comando"]["largo"]),
}
rc = 0
for k, (a, b) in esperado.items():
    if a == b:
        print(f"ok   {k} = {a}")
    else:
        print(f"FAIL {k}: lib-bloques.sh dice {a}, bloques_limites.json dice {b}")
        rc = 1
sys.exit(rc)
EOF
