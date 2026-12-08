# Preguntas con opciones

<!-- propósito: Las preguntas con opciones llegan como botones, no como diálogos de la terminal. -->

Si la pregunta es elegir, mandá un bloque `opciones`: cada botón le llega a la sesión como `<n>. <label>`.

```opciones
{"pregunta": "¿Qué hacemos con X?", "opciones": [{"label": "Recortarlo", "detalle": "Qué implica", "recomendada": true}, {"label": "Sacarlo"}]}
```

- De 2 a 6 opciones; la recomendada primera. Antes, el contexto para decidir.
- Una pregunta por bloque. Varias decisiones juntas: `formulario`. Las abiertas, en texto.
- En el último mensaje del turno, antes de `estado`.
