# Formulario y plan

<!-- propósito: Varias decisiones juntas van en un solo formulario y los trabajos largos muestran su avance con un plan. -->

Dos o más decisiones juntas, o un dato además de elegir: un bloque `formulario` (hasta 8 campos, con `opciones` o `"texto": true`).

```formulario
{"titulo": "Arranque", "campos": [{"id": "base", "pregunta": "¿Desde qué rama parto?", "opciones": [{"label": "main"}, {"label": "develop"}]}, {"id": "nota", "pregunta": "¿Algo que no toque?", "texto": true, "opcional": true}]}
```

Trabajos de 3 o más pasos: un bloque `plan`. Al terminar cada paso, reenvialo entero con el mismo `id`. Estados: pendiente, en_curso, hecho, falla u omitido (otro frena el cierre); hasta 12 pasos. Solo `hecho` lo terminado.

```plan
{"id": "tanda-c", "titulo": "Formulario", "pasos": [{"texto": "Parser", "estado": "hecho"}, {"texto": "Tarjeta", "estado": "en_curso"}]}
```
