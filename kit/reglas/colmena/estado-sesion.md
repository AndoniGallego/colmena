# Estado de la sesión al cerrar

<!-- propósito: Al terminar o preguntar, la sesión cierra con tres líneas (qué hizo, qué falta, qué pide) para la tarjeta. -->

Al terminar un tramo, quedar esperando o preguntar, cerrá con un bloque `estado`; si usaste herramientas, es obligatorio.

```estado
{"hizo": "Saqué el mapa y reinicié Colmena", "falta": "Elegir el diseño de las tarjetas", "pide": "¿Cuál de las tres preferís?"}
```

- Hasta 120 caracteres por campo. `pide` solo si necesitás algo de Ando: sin `pide`, la tarjeta dice «Terminó» y le avisa, aunque haya `falta`.
- Lenguaje simple, sin nombres de archivos.
- Uno solo, al final de todo; no en mensajes intermedios.
