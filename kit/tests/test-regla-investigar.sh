#!/bin/bash
# La regla de investigar webs: global (sin aviso de Colmena), corta y con sus cuatro ideas.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGLA="$HERE/../reglas/trabajo/investigar-webs.md"
FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: esperado '$3', obtuve '$2'"; FAIL=1; fi; }

check "la regla existe" "$([ -f "$REGLA" ] && echo si || echo no)" "si"
check "pesa menos de 3000 caracteres" "$([ "$(wc -m < "$REGLA")" -lt 3000 ] && echo si || echo no)" "si"
check "no lleva el aviso de Colmena" "$(grep -c 'COLMENA_TERMINAL' "$REGLA")" "0"
check "tiene la línea de propósito" "$(grep -c '^<!-- propósito:' "$REGLA")" "1"
for frase in "no hay nada sobre el tema" "No reintentar" "abrió de verdad" "qué no se leyó" "research-sources"; do
  check "dice: $frase" "$([ "$(grep -c "$frase" "$REGLA")" -ge 1 ] && echo si || echo no)" "si"
done
for palabra in bloquearon login pago captcha; do
  check "distingue bloqueo ($palabra)" "$([ "$(grep -ci "$palabra" "$REGLA")" -ge 1 ] && echo si || echo no)" "si"
done
for palabra in "Presupuesto" "pocas lecturas" "qué no se leyó"; do
  check "presupuesto ($palabra)" "$([ "$(grep -c "$palabra" "$REGLA")" -ge 1 ] && echo si || echo no)" "si"
done
[ "$FAIL" = 0 ] && echo "todo ok" || echo "hay fallas"
exit "$FAIL"
