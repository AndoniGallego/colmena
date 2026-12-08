#!/bin/bash
# Librería compartida de los hooks: reconoce los bloques (estado, opciones, diagrama) igual que los dibuja Colmena.
# Qué cuenta como bloque (```estado, ```opciones, ```diagrama...): la misma regla que usa Colmena para
# dibujar las tarjetas (frontend/src/lib/segments.ts, fence.ts, estado.ts). Única definición: la usan
# el hook Stop, digest.sh y el test de ejemplos.
#  - apertura: línea con sangría opcional, 3+ ``` o ~~~, el tipo sin importar mayúsculas y lo que siga
#    (```estado json); necesita una línea después.
#  - cierre: el mismo carácter, igual o más largo, solo en su línea. Sin cierre, el bloque llega al final.
#  - JSON tolerante: si no parsea, se arreglan comillas tipográficas y comas finales y se reintenta.
#  - estado vale si tiene hizo, falta o pide con texto; pruebas, si tiene titulo con texto, 1-60 casos
#    todos con nombre con texto y resultado ok|falla|omitida, y textos dentro de los límites de informe-pruebas;
#    comando, si trae una línea de comando válida (comando.ts) y un motivo con texto de hasta 200; formulario, si algún campo tiene
#    pregunta con texto y (opciones con label con texto, o texto:true) (formulario.ts); plan, si algún paso
#    tiene texto (plan.ts); los demás, si son un objeto.
BLOQUES_JQ='
def bq_lenient:
  (sub("^\\s+"; "") | sub("\\s+$"; "")) as $b
  | ((try ($b | fromjson) catch null)
     // ($b | gsub("[“”]"; "\"") | gsub("[‘’]"; "'"'"'") | gsub(",\\s*(?<c>[}\\]])"; "\(.c)")
         | try fromjson catch null));
# kanban, timeline, grafico: las reglas de tablerosComun.ts, kanban.ts, timeline.ts y grafico.ts (textos largos se recortan, no invalidan).
def bq_txt: type == "string" and test("\\S");
def bq_opt: . == null or type == "string";
def bq_n($lo; $hi): type == "array" and length >= $lo and length <= $hi;
def bq_tarjeta: type == "object" and (.texto | bq_txt) and (.detalle | bq_opt);
def bq_columna:
  type == "object" and (.nombre | bq_txt)
  and ((has("tarjetas") | not) or ((.tarjetas | bq_n(0; 20)) and all(.tarjetas[]; bq_tarjeta)));
def bq_kanban:
  type == "object" and (.titulo | bq_opt) and (.columnas | bq_n(1; 6)) and all(.columnas[]; bq_columna);
def bq_estado_hito:
  . == null
  or (type == "string"
      and (sub("^\\s+"; "") | sub("\\s+$"; "") | ascii_downcase | gsub("[\\s-]+"; "_") | IN("hecho", "en_curso", "pendiente")));
def bq_hito: type == "object" and (.texto | bq_txt) and (.fecha | bq_opt) and (.detalle | bq_opt) and (.estado | bq_estado_hito);
def bq_timeline:
  type == "object" and (.titulo | bq_opt) and (.hitos | bq_n(1; 20)) and all(.hitos[]; bq_hito);
def bq_tipo_grafico:
  if (.tipo | type) == "string" then (.tipo | sub("^\\s+"; "") | sub("\\s+$"; "") | ascii_downcase) else "" end;
def bq_serie($largo):
  type == "object" and (.nombre | bq_opt) and (.valores | type == "array" and length == $largo)
  and all(.valores[]; type == "number" and . >= 0 and . <= 1e15);
def bq_grafico_de($t):
  ($t == "torta") as $torta
  | (.titulo | bq_txt) and (.unidad | bq_opt)
    and (.etiquetas | bq_n(if $t == "lineas" then 2 else 1 end; if $torta then 6 else 12 end))
    and all(.etiquetas[]; bq_txt)
    and (.series | bq_n(1; if $torta then 1 else 4 end))
    and (.etiquetas | length) as $largo
    | all(.series[]; bq_serie($largo))
      and (($torta | not) or ((.series[0].valores | add) > 0));
def bq_grafico:
  type == "object" and (bq_tipo_grafico | IN("barras", "lineas", "torta")) and bq_grafico_de(bq_tipo_grafico);
# pruebas y comando: informe-pruebas.md y comando-sesion.md (pruebas.ts y comando.ts); acá los largos no se recortan: frenan.
def bq_max($n): . == null or (type == "string" and length <= $n);
def bq_caso:
  type == "object" and (.nombre | bq_txt and length <= 120)
  and ((.resultado // null) | type == "string"
       and (sub("^\\s+"; "") | sub("\\s+$"; "") | ascii_downcase | IN("ok", "falla", "omitida")))
  and (.detalle | bq_max(400)) and (.evidencia | bq_max(500));
def bq_pruebas:
  type == "object" and (.titulo | bq_txt and length <= 100) and (.resumen | bq_max(300))
  and (.casos | bq_n(1; 60)) and all(.casos[]; bq_caso);
def bq_linea_comando:
  type == "string" and length >= 1 and length <= 500 and test("\\S")
  and (test("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Co}\\p{Cn}]") | not) and (test("(?!\\x20)\\p{Zs}") | not)
  and (test("^ | $") | not) and (startswith("-") | not) and (endswith("\\") | not);
def bq_comando:
  type == "object" and (.comando | bq_linea_comando) and (.motivo | bq_txt and length <= 200) and (.carpeta | bq_max(500));
# plan: plan.ts. Un estado desconocido el front lo vuelve pendiente en silencio y corta en 12 pasos: acá frenan.
def bq_paso: type == "object" and ((.texto // null) | type) == "string" and (.texto | test("\\S"));
def bq_estado_paso:
  . == null
  or (type == "string"
      and (sub("^\\s+"; "") | sub("\\s+$"; "") | ascii_downcase | gsub("[\\s-]+"; "_") | IN("pendiente", "en_curso", "hecho", "falla", "omitido")));
def bq_plan:
  type == "object" and ((.pasos // null) | type) == "array"
  and ([.pasos[] | select(bq_paso)] as $p | ($p | length) >= 1 and ($p | length) <= 12 and all($p[]; .estado | bq_estado_paso));
# Motivo concreto de por qué Colmena no dibujaría un bloque pruebas, comando o plan (null si no sabe).
def bq_excede($n): type == "string" and length > $n;
def bq_no_texto: . != null and type != "string";
def bq_porque_caso:
  if type != "object" then "no es un objeto"
  elif (.nombre | bq_txt | not) then "no tiene nombre"
  elif (.nombre | bq_excede(120)) then "tiene nombre de más de 120 caracteres"
  elif ((.resultado // null) | type == "string"
        and (sub("^\\s+"; "") | sub("\\s+$"; "") | ascii_downcase | IN("ok", "falla", "omitida")) | not)
    then "tiene resultado inválido (ok, falla u omitida)"
  elif (.detalle | bq_no_texto) then "tiene detalle que no es texto"
  elif (.detalle | bq_excede(400)) then "tiene detalle de más de 400 caracteres"
  elif (.evidencia | bq_no_texto) then "tiene evidencia que no es texto"
  elif (.evidencia | bq_excede(500)) then "tiene evidencia de más de 500 caracteres"
  else null end;
def bq_porque_pruebas:
  if type != "object" then "no es un objeto"
  elif (.titulo | bq_txt | not) then "falta titulo"
  elif (.titulo | bq_excede(100)) then "el titulo supera 100 caracteres"
  elif (.resumen | bq_no_texto) then "el resumen no es texto"
  elif (.resumen | bq_excede(300)) then "el resumen supera 300 caracteres"
  elif ((.casos // null) | bq_n(1; 60) | not) then "tiene que haber de 1 a 60 casos"
  else ([.casos | to_entries[] | (.value | bq_porque_caso) as $m | select($m != null) | "el caso \(.key + 1) \($m)"] | first) end;
def bq_porque_comando:
  if type != "object" then "no es un objeto"
  elif (.comando | type != "string" or (test("\\S") | not)) then "falta comando"
  elif (.comando | bq_excede(500)) then "el comando supera 500 caracteres"
  elif (.comando | test("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Co}\\p{Cn}]") or test("(?!\\x20)\\p{Zs}")) then "el comando tiene saltos de línea o caracteres invisibles"
  elif (.comando | test("^ | $")) then "el comando tiene espacios al principio o al final"
  elif (.comando | startswith("-")) then "el comando empieza con -"
  elif (.comando | endswith("\\")) then "el comando termina con \\"
  elif (.motivo | bq_txt | not) then "falta motivo"
  elif (.motivo | bq_excede(200)) then "el motivo supera 200 caracteres"
  elif (.carpeta | bq_no_texto) then "la carpeta tiene que ser texto"
  elif (.carpeta | bq_excede(500)) then "la carpeta supera 500 caracteres"
  else null end;
def bq_porque_plan:
  if type != "object" then "no es un objeto"
  elif ((.pasos // null) | type) != "array" then "falta la lista pasos"
  elif ([.pasos[] | select(bq_paso)] | length) == 0 then "ningún paso tiene texto"
  elif ([.pasos[] | select(bq_paso)] | length) > 12 then "tiene más de 12 pasos"
  else ([.pasos | to_entries[] | select((.value | bq_paso) and (.value.estado | bq_estado_paso | not)) | "el paso \(.key + 1) tiene estado desconocido (pendiente, en_curso, hecho, falla u omitido)"] | first) end;
def bq_porque($k):
  if $k == "pruebas" then bq_porque_pruebas elif $k == "comando" then bq_porque_comando elif $k == "plan" then bq_porque_plan else null end;
def bq_valor($k):
  if $k == "kanban" then (if bq_kanban then . else null end)
  elif $k == "timeline" then (if bq_timeline then . else null end)
  elif $k == "grafico" then (if bq_grafico then . else null end)
  elif $k == "estado" then
    (if type == "object" then with_entries(select((.key == "hizo" or .key == "falta" or .key == "pide")
       and (.value | type) == "string" and (.value | test("\\S")))) else {} end)
    | if length > 0 then . else null end
  elif $k == "pruebas" then (if bq_pruebas then . else null end)
  elif $k == "comando" then (if bq_comando then . else null end)
  elif $k == "formulario" then
    (if type == "object" and ((.campos // null) | type) == "array"
        and any(.campos[]?; type == "object" and ((.pregunta // null) | type) == "string" and (.pregunta | test("\\S"))
            and (.texto == true
                 or (((.opciones // null) | type) == "array"
                     and any(.opciones[]?; type == "object" and ((.label // null) | type) == "string" and (.label | test("\\S"))))))
     then . else null end)
  elif $k == "plan" then
    (if bq_plan then . else null end)
  elif type == "object" then . else null end;
def bq_cerrar($L; $b; $fin; $cerrado):
  ($L[$b.ini + 1:$fin] | join("\n")) as $c
  | ($c | bq_lenient) as $crudo
  | {tipo: $b.k, crudo: $crudo, valor: ($crudo | bq_valor($b.k)), cerrado: $cerrado,
     texto: ($L[$b.ini:(if $cerrado then $fin + 1 else $fin end)] | join("\n"))};
def bq_fence: index("```") != null or index("~~~") != null;
# texto -> [{md} | {tipo, valor (null si Colmena no lo mostraría), cerrado, texto}]
def bq_segmentos:
  if bq_fence | not then [{md: .}] else
  split("\n") as $L | ($L | length) as $n
  | reduce ([range(0; $n) | select($L[.][0:1] | . == "`" or . == "~" or . == " " or . == "\t")][]) as $i ({out: [], desde: 0, blk: null};
      .blk as $b
      | if $b == null then
          ([$L[$i] | capture("^[ \\t]*(?<f>`{3,}|~{3,})[ \\t]*(?<k>opciones|diagrama|pregunta|aviso|estado|pruebas|comando|flujo|formulario|plan|kanban|timeline|grafico)(?![A-Za-z0-9_])"; "i")] | .[0]) as $o
          | if $o != null and $i < $n - 1 then
              (if $i > .desde then .out += [{md: ($L[.desde:$i] | join("\n"))}] else . end)
              | .blk = {k: ($o.k | ascii_downcase), c: $o.f[0:1], len: ($o.f | length), ini: $i}
            else . end
        elif ($L[$i] | test("^[ \\t]*" + (if $b.c == "`" then "`" else "~" end) + "{" + ($b.len | tostring) + ",}[ \\t]*$")) then
          .out += [bq_cerrar($L; $b; $i; true)] | .blk = null | .desde = $i + 1
        else . end)
  | (if .blk != null then .out += [bq_cerrar($L; .blk; $n; false)] | .blk = null | .desde = $n else . end)
  | (if .desde < $n then .out += [{md: ($L[.desde:$n] | join("\n"))}] else . end)
  | .out end;
'

# bloques_contar TIPO: lee texto por stdin e imprime "validos invalidos" de los bloques de ese tipo.
bloques_contar() {
  jq -Rsr --arg t "$1" "$BLOQUES_JQ"'
    [bq_segmentos[] | select(.tipo == $t)]
    | "\(map(select(.valor != null)) | length) \(map(select(.valor == null)) | length)"'
}

# bloques_motivos TIPO: lee texto por stdin e imprime una línea "tipo: motivo" por cada bloque roto (pruebas, comando, plan).
bloques_motivos() {
  jq -Rsr --arg t "$1" "$BLOQUES_JQ"'
    [bq_segmentos[] | select(.tipo == $t and .valor == null)
     | (if .crudo == null then "no es un JSON válido" else (.crudo | bq_porque($t)) end)
     | select(. != null) | "\($t): \(.)"] | .[]'
}
