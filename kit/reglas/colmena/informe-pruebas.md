# Informe de pruebas

<!-- propósito: Al terminar una ronda de pruebas, la sesión la resume en una tarjeta con ✓, ✗ y capturas. -->

Al terminar una ronda de pruebas, contala en un bloque `pruebas`: Ando la ve de un vistazo y queda en la Biblioteca.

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
- Topes (el gancho Stop los exige): título 100, casos 1-60, nombre 120, resultado ok/falla/omitida, detalle 400.
- Lo que no verificaste va `omitida`, nunca `ok`.
