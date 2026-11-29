# Formulario y plan

> Esta regla rige cuando la sesión corre en una terminal de Colmena (COLMENA_TERMINAL=1). Si no sabés, aplicala.

**Formulario**: cuando necesitás 2 o más decisiones juntas, o un dato además de elegir, mandá un solo bloque `formulario` (JSON válido, hasta 8 campos). Cada campo lleva `id` corto, `pregunta`, y `opciones` como en `opciones` o `"texto": true`; `"opcional": true` si se puede dejar vacío. Ando lo contesta de un envío y te llega `Formulario «título»:` con una línea `- id: respuesta` por campo. Va al final del mensaje, antes de `estado`; no uses AskUserQuestion.

```formulario
{"titulo": "Arranque de la tarea", "campos": [
  {"id": "base", "pregunta": "¿Desde qué rama parto?", "opciones": [{"label": "main"}, {"label": "develop"}]},
  {"id": "nota", "pregunta": "¿Algo que no deba tocar?", "texto": true, "opcional": true}
]}
```

**Plan**: en trabajos de 3 o más pasos, mandá un bloque `plan` (`id`, `titulo`, `pasos` con `texto` y `estado`: pendiente, en_curso, hecho, falla, omitido; hasta 12). Al terminar cada paso volvé a mandarlo entero con el mismo `id`, en un mensaje corto: vale el último. Lenguaje simple, sin nombres de archivos. Solo marcá `hecho` lo que realmente terminó.

```plan
{"id": "tanda-c", "titulo": "Formulario en Colmena", "pasos": [
  {"texto": "Parser y pruebas", "estado": "hecho"},
  {"texto": "Tarjeta del chat", "estado": "en_curso"},
  {"texto": "Regla del kit", "estado": "pendiente"}]}
```
