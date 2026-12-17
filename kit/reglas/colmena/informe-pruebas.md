# Informe de pruebas

<!-- propósito: Al terminar una ronda de pruebas, la sesión la resume en una tarjeta con ✓, ✗ y capturas. -->

Al terminar una ronda de pruebas, contala en un bloque `pruebas`.

```pruebas
{"titulo": "Home en el celu", "casos": [
 {"nombre": "Carga Novedades", "resultado": "ok", "evidencia": "ss_1617g80dx"},
 {"nombre": "Carrusel a 390px", "resultado": "ok", "evidencia": "/tmp/capturas/carrusel.png"},
 {"nombre": "Categoría inválida", "resultado": "falla", "detalle": "Dio 500; esperaba 404"},
 {"nombre": "Pago", "resultado": "omitida", "detalle": "No toca el checkout"}]}
```

- Un caso por cosa verificada, en lenguaje de usuario.
- En una falla, lo que viste y lo que esperabas.
- `evidencia`: el ID `ss_…` de una captura del Chrome o la ruta absoluta de una imagen. Si hubo captura, ponela.
- Lo que no verificaste va `omitida`, nunca `ok`.
