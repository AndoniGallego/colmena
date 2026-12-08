#!/bin/bash
# Valida que los bloques de ejemplo (diagrama, opciones, estado, pruebas, formulario, plan) de reglas/ y skills/
# sean los que Colmena muestra.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/.."
# shellcheck source=../ganchos/lib-bloques.sh
. "$REPO/ganchos/lib-bloques.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: esperado '$3', obtuve '$2'"; FAIL=1; fi; }

# validar_archivos ARCHIVO...: un ok/FAIL por archivo y tipo con bloques; devuelve 1 si alguno falla.
# Deja en VALIDOS la cantidad de bloques válidos de tipo diagrama.
VALIDOS=0
validar_archivos() {
  local f tipo ok bad n rc=0
  for f in "$@"; do
    for tipo in diagrama opciones estado pruebas formulario plan; do
      read -r ok bad < <(bloques_contar "$tipo" < "$f")
      n=$((ok + bad))
      [ "$tipo" = diagrama ] && VALIDOS=$((VALIDOS + ok))
      [ "$n" = 0 ] && continue
      if [ "$bad" = 0 ]; then echo "ok   $f: $n bloque(s) $tipo válidos"
      else echo "FAIL $f: $bad de $n bloque(s) $tipo inválidos"; rc=1; fi
    done
  done
  return "$rc"
}

SK="$REPO/skills/diagramas/SKILL.md"
check "skills/diagramas/SKILL.md existe" "$([ -f "$SK" ] && echo si || echo no)" "si"
check "SKILL.md empieza con ---" "$(head -1 "$SK" 2>/dev/null)" "---"
check "SKILL.md tiene name: diagramas" "$(grep -c '^name: diagramas$' "$SK" 2>/dev/null)" "1"
check "SKILL.md: los ejemplos no llevan icono (el dibujo sale del tipo)" "$(grep -c '"icono"' "$SK" 2>/dev/null)" "0"
check "SKILL.md: dice que icono se ignora" "$(grep -c 'icono.*se ignora' "$SK" 2>/dev/null)" "1"

shopt -s nullglob
validar_archivos "$REPO"/reglas/*/*.md "$REPO"/skills/*/SKILL.md || FAIL=1

# Cada regla de colmena/ que pide un bloque trae un ejemplo válido de ese bloque.
for par in estado-sesion:estado preguntas-con-opciones:opciones informe-pruebas:pruebas formulario-y-plan:formulario formulario-y-plan:plan; do
  f="$REPO/reglas/colmena/${par%%:*}.md"; tipo="${par#*:}"
  read -r ok bad < <(bloques_contar "$tipo" < "$f")
  check "${par%%:*}: al menos un $tipo válido" "$([ "${ok:-0}" -ge 1 ] && [ "${bad:-1}" = 0 ] && echo si || echo no)" "si"
done

VALIDOS=0
validar_archivos "$SK" >/dev/null 2>&1
check "la skill tiene al menos un diagrama válido" "$([ "$VALIDOS" -ge 1 ] && echo si || echo no)" "si"

printf '# roto\n\n```diagrama\n{"nodos": [\n```\n' > "$T/roto.md"
validar_archivos "$T/roto.md" >/dev/null 2>&1
check "la fixture rota se detecta" "$?" "1"

printf '# vacio\n\n```estado\n{}\n```\n' > "$T/vacio.md"
validar_archivos "$T/vacio.md" >/dev/null 2>&1
check "un estado vacío se detecta" "$?" "1"

[ "$FAIL" = 0 ] && echo "todo ok" || echo "hay fallas"
exit "$FAIL"
