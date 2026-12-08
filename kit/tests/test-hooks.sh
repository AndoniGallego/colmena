#!/bin/bash
# Tests de los hooks de andokit (sin-askuser, stop-bloques) con datos sintéticos.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOKS="$HERE/../ganchos"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT

FAIL=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: esperado '$3', obtuve '$2'"; FAIL=1; fi; }

# A1: sin-askuser
out=$(printf '{"tool_name":"AskUserQuestion"}' | "$HOOKS/andokit-sin-askuser.sh"); rc=$?
check "askuser exit 0" "$rc" "0"
check "askuser deny" "$(printf '%s' "$out" | jq -r .hookSpecificOutput.permissionDecision)" "deny"
check "askuser reason" "$(printf '%s' "$out" | jq -r .hookSpecificOutput.permissionDecisionReason)" 'Usá un bloque ```opciones en el texto (regla preguntas-con-opciones)'

# A2: stop-bloques
STOP="$HOOKS/andokit-stop-bloques.sh"
F='```'
VALIDO="Listo.
${F}estado
{\"hizo\":\"algo\"}
${F}"
SINEST="Listo, sin bloque."
OPC_MAL="${VALIDO}
${F}opciones
{no es json
${F}"
DIA_MAL="${VALIDO}
${F}diagrama
[1,2]
${F}"
# tr "<texto>" [con_tool]: transcript sintético
tr_mk() {
  local f="$T/tr.jsonl"
  jq -nc '{type:"user",message:{role:"user",content:"hacé algo"}}' > "$f"
  if [ "${2:-}" = tool ]; then
    jq -nc '{type:"assistant",message:{content:[{type:"tool_use",id:"t1",name:"Bash",input:{}}]}}' >> "$f"
    jq -nc '{type:"user",message:{content:[{type:"tool_result",tool_use_id:"t1",content:"ok"}]}}' >> "$f"
  fi
  jq -nc --arg t "$1" '{type:"assistant",message:{content:[{type:"text",text:$t}]}}' >> "$f"
  echo "$f"
}
stop() { printf '%s' "$1" | COLMENA_TERMINAL=1 "$STOP"; }
hin() { jq -nc --arg p "$1" --argjson a "${2:-false}" '{stop_hook_active:$a,transcript_path:$p}'; }

f=$(tr_mk "$SINEST" tool)
check "stop_hook_active no imprime" "$(stop "$(hin "$f" true)")" ""
f=$(tr_mk "$SINEST")
check "sin tool_use ni estado: vacío" "$(stop "$(hin "$f")")" ""
f=$(tr_mk "$SINEST" tool); out=$(stop "$(hin "$f")")
check "tool_use sin estado: block" "$(printf '%s' "$out" | jq -r .decision)" "block"
case "$(printf '%s' "$out" | jq -r .reason)" in *estado*) r=ok;; *) r=no;; esac
check "reason nombra estado" "$r" "ok"
f=$(tr_mk "$VALIDO" tool); check "tool_use y estado válido: vacío" "$(stop "$(hin "$f")")" ""
f=$(tr_mk "$(printf '%s\n%sestado\n{roto\n%s' hola "$F" "$F")" tool); out=$(stop "$(hin "$f")")
check "estado inválido: block" "$(printf '%s' "$out" | jq -r .decision)" "block"
f=$(tr_mk "$OPC_MAL" tool); out=$(stop "$(hin "$f")")
check "opciones inválido: block" "$(printf '%s' "$out" | jq -r .decision)" "block"
case "$(printf '%s' "$out" | jq -r .reason)" in *opciones*) r=ok;; *) r=no;; esac
check "reason nombra opciones" "$r" "ok"
f=$(tr_mk "$DIA_MAL" tool); out=$(stop "$(hin "$f")")
check "diagrama inválido: block" "$(printf '%s' "$out" | jq -r .decision)" "block"
case "$(printf '%s' "$out" | jq -r .reason)" in *diagrama*) r=ok;; *) r=no;; esac
check "reason nombra diagrama" "$r" "ok"

# formulario y plan: válidos pasan; los que Colmena no dibujaría frenan (mismas reglas que toFormulario/toPlan)
bloque_ok() { f=$(tr_mk "${VALIDO}
${F}$1
$2
${F}" tool); check "$3: vacío" "$(stop "$(hin "$f")")" ""; }
bloque_mal() {
  f=$(tr_mk "${VALIDO}
${F}$1
$2
${F}" tool); out=$(stop "$(hin "$f")")
  check "$3: block" "$(printf '%s' "$out" | jq -r .decision)" "block"
  case "$(printf '%s' "$out" | jq -r .reason)" in *"$1"*) r=ok;; *) r=no;; esac
  check "$3: reason nombra $1" "$r" "ok"
}
bloque_ok formulario '{"titulo":"Arranque","campos":[{"id":"base","pregunta":"¿Desde qué rama?","opciones":[{"label":"main"},{"label":"develop"}]},{"id":"nota","pregunta":"¿Algo?","texto":true,"opcional":true}]}' "formulario válido"
bloque_ok formulario '{"campos":[{"pregunta":"¿Cuál?","opciones":[{"label":"a"}]}, {"pregunta":"","texto":true}]}' "formulario con un campo válido y otro descartable"
bloque_mal formulario '{roto' "formulario JSON roto"
bloque_mal formulario '[1,2]' "formulario que no es objeto"
bloque_mal formulario '{"titulo":"x"}' "formulario sin campos"
bloque_mal formulario '{"titulo":"x","campos":[]}' "formulario con campos vacíos"
bloque_mal formulario '{"campos":[{"id":"a","pregunta":"¿Qué?"}]}' "formulario campo sin opciones ni texto"
bloque_mal formulario '{"campos":[{"id":"a","pregunta":"  ","texto":true}]}' "formulario campo sin pregunta"
bloque_mal formulario '{"campos":[{"id":"a","pregunta":"¿Qué?","texto":"si"}]}' "formulario con texto no booleano"
bloque_mal formulario '{"campos":[{"id":"a","pregunta":"¿Qué?","opciones":[{"detalle":"sin label"}]}]}' "formulario con opciones sin label"
bloque_ok plan '{"id":"tanda-c","titulo":"Formulario","pasos":[{"texto":"Parser","estado":"hecho"},{"texto":"Tarjeta","estado":"en_curso"},{"texto":"Regla"}]}' "plan válido"
bloque_mal plan '{roto' "plan JSON roto"
bloque_mal plan '[1]' "plan que no es objeto"
bloque_mal plan '{"id":"x","titulo":"t"}' "plan sin pasos"
bloque_mal plan '{"id":"x","pasos":[]}' "plan con pasos vacíos"
bloque_mal plan '{"id":"x","pasos":[{"estado":"hecho"},{"texto":"  "}]}' "plan con pasos sin texto"
# pruebas y comando: límites de informe-pruebas y comando-sesion (frontend/src/lib/pruebas.ts, comando.ts)
L101=$(printf 'a%.0s' $(seq 1 101)); L121=$(printf 'a%.0s' $(seq 1 121)); L401=$(printf 'a%.0s' $(seq 1 401))
L501=$(printf 'a%.0s' $(seq 1 501)); L201=$(printf 'a%.0s' $(seq 1 201)); L301=$(printf 'a%.0s' $(seq 1 301))
bloque_ok pruebas '{"titulo":"Home","resumen":"r","casos":[{"nombre":"Carga","resultado":"ok","evidencia":"ss_abc123"},{"nombre":"Ajax","resultado":"falla","detalle":"500"},{"nombre":"Pago","resultado":"omitida"}]}' "pruebas válido"
bloque_mal pruebas '{roto' "pruebas JSON roto"
bloque_mal pruebas '{"casos":[{"nombre":"a","resultado":"ok"}]}' "pruebas sin titulo"
bloque_mal pruebas '{"titulo":"t","casos":[]}' "pruebas sin casos"
bloque_mal pruebas '{"titulo":"t","casos":[{"nombre":"a","resultado":"ok"},{"nombre":"b","resultado":"bien"}]}' "pruebas con un caso de resultado inválido"
bloque_mal pruebas '{"titulo":"t","casos":[{"nombre":"","resultado":"ok"}]}' "pruebas con caso sin nombre"
bloque_mal pruebas "{\"titulo\":\"$L101\",\"casos\":[{\"nombre\":\"a\",\"resultado\":\"ok\"}]}" "pruebas con titulo largo"
bloque_mal pruebas "{\"titulo\":\"t\",\"resumen\":\"$L301\",\"casos\":[{\"nombre\":\"a\",\"resultado\":\"ok\"}]}" "pruebas con resumen largo"
bloque_mal pruebas "{\"titulo\":\"t\",\"casos\":[{\"nombre\":\"$L121\",\"resultado\":\"ok\"}]}" "pruebas con nombre largo"
bloque_mal pruebas "{\"titulo\":\"t\",\"casos\":[{\"nombre\":\"a\",\"resultado\":\"ok\",\"detalle\":\"$L401\"}]}" "pruebas con detalle largo"
bloque_mal pruebas "{\"titulo\":\"t\",\"casos\":[{\"nombre\":\"a\",\"resultado\":\"ok\",\"evidencia\":\"/$L501\"}]}" "pruebas con evidencia larga"
CASOS61=$(jq -nc '[range(0;61) | {nombre:"c\(.)",resultado:"ok"}]')
bloque_mal pruebas "{\"titulo\":\"t\",\"casos\":$CASOS61}" "pruebas con 61 casos"
bloque_ok comando '{"comando":"glab auth login --hostname gitlab.com","motivo":"Venció la sesión","carpeta":"/home/u/x"}' "comando válido"
bloque_mal comando '{roto' "comando JSON roto"
bloque_mal comando '[1]' "comando que no es objeto"
bloque_mal comando '{"motivo":"algo"}' "comando sin comando"
bloque_mal comando '{"comando":"ls","motivo":""}' "comando sin motivo"
bloque_mal comando '{"comando":"ls"}' "comando sin campo motivo"
bloque_mal comando '{"comando":"-rf /","motivo":"x"}' "comando que empieza con guion"
bloque_mal comando '{"comando":" ls","motivo":"x"}' "comando con espacio al inicio"
bloque_mal comando '{"comando":"ls ","motivo":"x"}' "comando con espacio al final"
bloque_mal comando '{"comando":"ls\ncat","motivo":"x"}' "comando de dos líneas"
bloque_mal comando '{"comando":"ls\u0007","motivo":"x"}' "comando con carácter de control"
bloque_mal comando '{"comando":"ls\u200bx","motivo":"x"}' "comando con carácter invisible"
bloque_mal comando "{\"comando\":\"$L501\",\"motivo\":\"x\"}" "comando largo"
bloque_mal comando "{\"comando\":\"ls\",\"motivo\":\"$L201\"}" "comando con motivo largo"
bloque_mal comando '{"comando":"ls","motivo":"x","carpeta":5}' "comando con carpeta no texto"
# el motivo del bloqueo dice qué bloque y qué falló en concreto
motivo_de() { # tipo json -> reason
  local f; f=$(tr_mk "${VALIDO}
${F}$1
$2
${F}" tool); stop "$(hin "$f")" | jq -r '.reason // empty'
}
motivo() { # descripción tipo json fragmento
  case "$(motivo_de "$2" "$3")" in *"$4"*) check "motivo: $1" ok ok;; *) check "motivo: $1" "$(motivo_de "$2" "$3")" "…$4…";; esac
}
motivo "pruebas detalle largo" pruebas "{\"titulo\":\"t\",\"casos\":[{\"nombre\":\"a\",\"resultado\":\"ok\"},{\"nombre\":\"b\",\"resultado\":\"ok\"},{\"nombre\":\"c\",\"resultado\":\"ok\",\"detalle\":\"$L401\"}]}" "pruebas: el caso 3 tiene detalle de más de 400 caracteres"
motivo "pruebas resultado inválido" pruebas '{"titulo":"t","casos":[{"nombre":"a","resultado":"bien"}]}' "pruebas: el caso 1 tiene resultado inválido (ok, falla u omitida)"
motivo "pruebas sin titulo" pruebas '{"casos":[{"nombre":"a","resultado":"ok"}]}' "pruebas: falta titulo"
motivo "pruebas sin casos" pruebas '{"titulo":"t","casos":[]}' "pruebas: tiene que haber de 1 a 60 casos"
motivo "pruebas JSON roto" pruebas '{roto' "pruebas: no es un JSON válido"
motivo "comando sin motivo" comando '{"comando":"ls"}' "comando: falta motivo"
motivo "comando con guion" comando '{"comando":"-rf /","motivo":"x"}' "comando: el comando empieza con -"
motivo "comando termina en barra" comando '{"comando":"ls \\","motivo":"x"}' "comando: el comando termina con \\"
motivo "comando largo" comando "{\"comando\":\"$L501\",\"motivo\":\"x\"}" "comando: el comando supera 500 caracteres"
motivo "comando con espacio al borde" comando '{"comando":" ls","motivo":"x"}' "comando: el comando tiene espacios al principio o al final"
motivo "comando de dos líneas" comando '{"comando":"ls\ncat","motivo":"x"}' "comando: el comando tiene saltos de línea o caracteres invisibles"
motivo "comando con motivo largo" comando "{\"comando\":\"ls\",\"motivo\":\"$L201\"}" "comando: el motivo supera 200 caracteres"
motivo "cita skill diagramas" comando '{"motivo":"x"}' "skill diagramas"
case "$(motivo_de comando '{"motivo":"x"}')" in *", diagramas,"*) r=no;; *) r=ok;; esac
check "motivo: ya no cita la regla borrada diagramas" "$r" "ok"
# plan: un estado desconocido el front lo vuelve pendiente en silencio: frena
bloque_ok plan '{"pasos":[{"texto":"a","estado":"En curso"},{"texto":"b","estado":"omitido"},{"texto":"c","estado":null}]}' "plan con estados válidos (tolerante a mayúsculas y espacios)"
bloque_mal plan '{"pasos":[{"texto":"a","estado":"terminado"}]}' "plan con estado desconocido"
motivo "plan estado desconocido" plan '{"pasos":[{"texto":"a","estado":"hecho"},{"texto":"b","estado":"terminado"}]}' "plan: el paso 2 tiene estado desconocido (pendiente, en_curso, hecho, falla u omitido)"
motivo "plan con más de 12 pasos" plan "{\"pasos\":$(jq -nc '[range(0;13) | {texto:"p\(.)"}]')}" "plan: tiene más de 12 pasos"
# kanban, timeline y grafico: mismas reglas que toKanban/toTimeline/toGrafico (frontend/src/lib/tablerosComun.ts)
bloque_ok kanban '{"titulo":"Tanda","columnas":[{"nombre":"Hacer","tarjetas":[{"texto":"A","detalle":"x"}]},{"nombre":"Hecho"}]}' "kanban válido"
bloque_mal kanban '{roto' "kanban JSON roto"
bloque_mal kanban '{"columnas":[]}' "kanban sin columnas"
bloque_mal kanban '{"columnas":[{"nombre":"A","tarjetas":[{"texto":""}]}]}' "kanban con tarjeta sin texto"
bloque_mal kanban '{"columnas":[{"nombre":"A","tarjetas":null}]}' "kanban con tarjetas null"
bloque_ok timeline '{"hitos":[{"texto":"a","estado":"En curso","fecha":"hoy"},{"texto":"b"}]}' "timeline válido"
bloque_mal timeline '{"hitos":[{"texto":"a","estado":"casi"}]}' "timeline con estado desconocido"
bloque_mal timeline '{"hitos":[]}' "timeline sin hitos"
bloque_ok grafico '{"tipo":"barras","titulo":"T","etiquetas":["a","b"],"series":[{"valores":[1,2]}]}' "grafico válido"
bloque_ok grafico '{"tipo":"torta","titulo":"T","etiquetas":["a","b"],"series":[{"valores":[1,0]}]}' "grafico torta válido"
bloque_mal grafico '{"tipo":"radar","titulo":"T","etiquetas":["a"],"series":[{"valores":[1]}]}' "grafico de tipo desconocido"
bloque_mal grafico '{"tipo":"barras","titulo":"T","etiquetas":["a","b"],"series":[{"valores":[1]}]}' "grafico con valores de menos"
bloque_mal grafico '{"tipo":"barras","titulo":"T","etiquetas":["a"],"series":[{"valores":[1.7e308]}]}' "grafico con valor enorme"
bloque_mal grafico '{"tipo":"lineas","titulo":"T","etiquetas":["a"],"series":[{"valores":[1]}]}' "grafico de líneas con un punto"
bloque_mal grafico '{"tipo":"torta","titulo":"T","etiquetas":["a"],"series":[{"valores":[0]}]}' "grafico torta sin suma"

f=$(tr_mk "$SINEST" tool)
mkdir "$T/nojq"; ln -s "$(command -v bash)" "$T/nojq/bash"; ln -s "$(command -v cat)" "$T/nojq/cat"
out=$(hin "$f" | COLMENA_TERMINAL=1 PATH="$T/nojq" "$T/nojq/bash" "$STOP"); rc=$?
check "fail-open sin jq: salida" "$out" ""; check "fail-open sin jq: rc" "$rc" "0"
out=$(stop "$(jq -nc --arg p "$T/no-existe" '{stop_hook_active:false,transcript_path:$p}')"); rc=$?
check "fail-open transcript inexistente: salida" "$out" ""; check "fail-open transcript inexistente: rc" "$rc" "0"
out=$(stop 'basura'); rc=$?
check "fail-open no JSON: salida" "$out" ""; check "fail-open no JSON: rc" "$rc" "0"

f=$(tr_mk "$SINEST" tool)
check "sin COLMENA_TERMINAL: vacío" "$(printf '%s' "$(hin "$f")" | env -u COLMENA_TERMINAL "$STOP")" ""

f=$(tr_mk "$VALIDO" tool)
out=$(stop "$(jq -nc --arg p "$f" --arg m "$SINEST" '{stop_hook_active:false,transcript_path:$p,last_assistant_message:$m}')")
check "usa last_assistant_message: block" "$(printf '%s' "$out" | jq -r .decision)" "block"

# K1 menores: reset por prompt, sidechain, opciones/diagrama válidos
J() { jq -nc "$@"; }
OPC_OK="${VALIDO}
${F}opciones
{\"pregunta\":\"x\",\"opciones\":[]}
${F}
${F}diagrama
{\"titulo\":\"x\"}
${F}"
f=$(tr_mk "$OPC_OK" tool)
check "opciones y diagrama válidos: vacío" "$(stop "$(hin "$f")")" ""

f="$T/m1.jsonl"
{ J '{type:"user",message:{content:"uno"}}'
  J '{type:"assistant",message:{content:[{type:"tool_use",id:"a",name:"Bash",input:{}}]}}'
  J --arg t "$VALIDO" '{type:"assistant",message:{content:[{type:"text",text:$t}]}}'
  J '{type:"user",message:{content:"dos"}}'
  J '{type:"assistant",message:{content:[{type:"tool_use",id:"b",name:"Bash",input:{}}]}}'; } > "$f"
check "M1: texto de turno anterior no cubre el actual" "$(stop "$(hin "$f")" | jq -r .decision)" "block"

f="$T/m5.jsonl"
{ J '{type:"user",message:{content:"uno"}}'
  J '{type:"assistant",message:{content:[{type:"tool_use",id:"a",name:"Bash",input:{}}]}}'
  J '{type:"user",message:{content:"dos"}}'
  J --arg t "$SINEST" '{type:"assistant",message:{content:[{type:"text",text:$t}]}}'; } > "$f"
check "M5: prompt nuevo resetea el flag de herramientas" "$(stop "$(hin "$f")")" ""

f="$T/m2a.jsonl"
{ J '{type:"user",message:{content:"uno"}}'
  J '{type:"assistant",message:{content:[{type:"tool_use",id:"a",name:"Bash",input:{}}]}}'
  J --arg t "$SINEST" '{type:"assistant",message:{content:[{type:"text",text:$t}]}}'
  J --arg t "$VALIDO" '{type:"assistant",isSidechain:true,message:{content:[{type:"text",text:$t}]}}'; } > "$f"
check "M2: sidechain no pisa el texto" "$(stop "$(hin "$f")" | jq -r .decision)" "block"

f="$T/m2b.jsonl"
{ J '{type:"user",message:{content:"uno"}}'
  J '{type:"assistant",isSidechain:true,message:{content:[{type:"tool_use",id:"a",name:"Bash",input:{}}]}}'
  J --arg t "$SINEST" '{type:"assistant",message:{content:[{type:"text",text:$t}]}}'; } > "$f"
check "M2: sidechain no prende el flag de herramientas" "$(stop "$(hin "$f")")" ""

# I-2: lo que cuenta como bloque es lo que Colmena muestra (segments.ts, fence.ts, estado.ts)
caso() { # nombre texto esperado(""|block)
  local f; f=$(tr_mk "$2" tool)
  check "colmena: $1" "$(stop "$(hin "$f")" | jq -r '.decision // empty' 2>/dev/null)" "$3"
}
T3='~~~'
caso "~~~estado se acepta" "Listo.
${T3}estado
{\"hizo\":\"algo\"}
${T3}" ""
caso "estado con info string se acepta" "Listo.
${F}estado json
{\"hizo\":\"algo\"}
${F}" ""
caso "cuatro backticks se aceptan" "Listo.
${F}\`estado
{\"hizo\":\"algo\"}
${F}\`" ""
caso "tipo en mayúsculas se acepta" "Listo.
${F}Estado
{\"hizo\":\"algo\"}
${F}" ""
caso "coma final se acepta" "Listo.
${F}estado
{\"hizo\":\"algo\",}
${F}" ""
caso "comillas tipográficas se aceptan" "Listo.
${F}estado
{“hizo”: “algo”}
${F}" ""
caso "estado final sin cerrar se acepta" "Listo.
${F}estado
{\"hizo\":\"algo\"}" ""
caso "fence con sangría se acepta" "Listo.
  ${F}estado
  {\"hizo\":\"algo\"}
  ${F}" ""
caso "cierre más largo se acepta" "Listo.
${F}estado
{\"hizo\":\"algo\"}
${F}\`" ""
caso "opciones con coma final se acepta" "${VALIDO}
${F}opciones
{\"pregunta\":\"x\",\"opciones\":[],}
${F}" ""
caso "pruebas válido + estado válido no bloquea" "Listo.
${F}pruebas
{\"titulo\":\"Login\",\"casos\":[{\"nombre\":\"entra\",\"resultado\":\"ok\"}]}
${F}
${F}estado
{\"hizo\":\"algo\"}
${F}" ""
caso "pruebas inválido bloquea aunque haya estado" "Listo.
${F}pruebas
{roto
${F}
${F}estado
{\"hizo\":\"algo\"}
${F}" "block"
caso "un estado dentro de pruebas no cuenta como estado" "Listo.
\`\`\`\`pruebas
{\"titulo\":\"X\",\"casos\":[{\"nombre\":\"n\",\"resultado\":\"ok\",\"detalle\":\"x\"}]}
${F}estado
{\"hizo\":\"falso\"}
${F}
\`\`\`\`" "block"
caso "estado vacío {} bloquea" "Listo.
${F}estado
{}
${F}" "block"
caso "estado sin hizo/falta/pide bloquea" "Listo.
${F}estado
{\"foo\":1}
${F}" "block"
caso "estado con campos en blanco bloquea" "Listo.
${F}estado
{\"hizo\":\"  \",\"falta\":\"\"}
${F}" "block"
caso "estado con hizo no texto bloquea" "Listo.
${F}estado
{\"hizo\":1}
${F}" "block"
caso "cierre más corto no cierra: bloquea" "Listo.
${F}\`estado
{\"hizo\":\"algo\"}
${F}" "block"
caso "cierre con otro carácter no cierra: bloquea" "Listo.
${T3}estado
{\"hizo\":\"algo\"}
${F}" "block"
caso "estadox no es estado: bloquea" "Listo.
${F}estadox
{\"hizo\":\"algo\"}
${F}" "block"

# A3: reglas-colmena (SessionStart)
RC="$HOOKS/andokit-reglas-colmena.sh"
KT="$T/kit"; mkdir -p "$KT/reglas/colmena"
printf '%s\n' '# Regla "con" comillas \ y barras' '<!-- propósito: algo -->' 'texto con "comillas" y \n barra \\ final' > "$KT/reglas/colmena/a.md"
printf '%s\n' '# Segunda' > "$KT/reglas/colmena/b.md"
rc_run() { env -u COLMENA_TERMINAL -u COLMENA_AYUDANTE "$@" ANDOKIT_KIT_DIR="$KT" "$RC" </dev/null; }
check "reglas sin COLMENA_TERMINAL: vacío" "$(rc_run)" ""
check "reglas con ayudante: vacío" "$(rc_run COLMENA_TERMINAL=1 COLMENA_AYUDANTE=copiloto)" ""
out=$(rc_run COLMENA_TERMINAL=1); rc=$?
check "reglas exit 0" "$rc" "0"
check "reglas hookEventName" "$(printf '%s' "$out" | jq -r .hookSpecificOutput.hookEventName)" "SessionStart"
ctx=$(printf '%s' "$out" | jq -r .hookSpecificOutput.additionalContext)
case "$ctx" in *'# Regla "con" comillas'*'# Segunda'*) r=ok;; *) r=no;; esac
check "reglas incluye ambas en orden" "$r" "ok"
case "$ctx" in *'<!-- propósito'*) r=no;; *) r=ok;; esac
check "reglas sin comentario propósito" "$r" "ok"
case "$ctx" in *'barra \\ final'*) r=ok;; *) r=no;; esac
check "reglas conserva barras" "$r" "ok"
check "reglas kit sin carpeta: vacío" "$(env COLMENA_TERMINAL=1 ANDOKIT_KIT_DIR="$T/nada" "$RC" </dev/null)" ""
# desde el kit real, por enlace simbólico
mkdir -p "$T/hk"; ln -s "$(cd "$HOOKS" && pwd)/andokit-reglas-colmena.sh" "$T/hk/andokit-reglas-colmena.sh"
out=$(env -u ANDOKIT_KIT_DIR -u COLMENA_AYUDANTE COLMENA_TERMINAL=1 "$T/hk/andokit-reglas-colmena.sh" </dev/null)
check "reglas por enlace: estado-sesion" "$(printf '%s' "$out" | jq -r .hookSpecificOutput.additionalContext | grep -c '^# Estado de la sesión al cerrar')" "1"

[ "$FAIL" = 0 ] && echo "todo ok" || echo "hay fallas"
exit "$FAIL"
