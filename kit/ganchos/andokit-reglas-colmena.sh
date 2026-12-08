#!/bin/bash
# Hook SessionStart: entrega las reglas de Colmena como contexto, solo en la sesión principal de una terminal de Colmena.
# Fail-open: ante cualquier problema sale 0 sin salida para no trabar el arranque.
[ "${COLMENA_TERMINAL:-}" = "1" ] || exit 0
[ -z "${COLMENA_AYUDANTE:-}" ] || exit 0
command -v python3 >/dev/null 2>&1 || exit 0
KIT="${ANDOKIT_KIT_DIR:-$(dirname "$(dirname "$(readlink -f "$0")")")}"
DIR="$KIT/reglas/colmena"
[ -d "$DIR" ] || exit 0
shopt -s nullglob
archivos=("$DIR"/*.md)
[ "${#archivos[@]}" -gt 0 ] || exit 0
cat "${archivos[@]}" 2>/dev/null | python3 -I -S -c '
import json, re, sys
t = sys.stdin.buffer.read().decode("utf-8", "replace")
t = re.sub(r"(?m)^[ \t]*<!--.*?-->[ \t]*\n?", "", t)
print(json.dumps({"hookSpecificOutput": {"hookEventName": "SessionStart", "additionalContext": t.strip()}}, ensure_ascii=False))
' 2>/dev/null || true
exit 0
