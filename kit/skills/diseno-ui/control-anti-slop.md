# Control anti-slop antes de cerrar una pantalla

Se pasa siempre, antes de decir que una pantalla está terminada. Es corto a propósito: si algo no cumple, se arregla o se dice en el reporte. Inspirado en las ideas de `fuentes/impeccable/` y `fuentes/taste-skill/`, escrito para Vue 3 + CSS propio.

## 1. Seis preguntas de cierre

Contestarlas una por una, con la pantalla a la vista, no de memoria.

1. **Específico**: ¿esto es de este producto o le serviría igual a la competencia? Si se cambia el nombre y nadie nota la diferencia, falta decisión propia (texto, ejemplo, dato, forma).
2. **Estados**: ¿están el vacío, el cargando, el error y el texto largo (o el nombre kilométrico, el número enorme)? Un estado sin diseñar es un bug.
3. **Contenido real**: ¿los textos y datos son los del producto, y no relleno tipo "Lorem ipsum", "Usuario 1", "Título aquí"?
4. **Jerarquía**: ¿cuál es el único elemento que manda? Si hay dos o tres que gritan, bajar los demás.
5. **Tokens**: ¿se usaron las variables CSS y los componentes del proyecto, y no colores, radios o espacios sueltos copiados a mano?
6. **Mirado de verdad**: ¿se vio renderizado, y el reporte dice qué no se pudo verificar (iPhone real, lector de pantalla, red lenta)?

## 2. Conteos

Se cuentan en la pantalla terminada. Pasarse de uno es señal de pantalla armada sin criterio.

| Qué | Tope |
| --- | --- |
| Colores de acento | 1 |
| Gamas de grises | 1 (todos los grises salen de la misma familia) |
| Escalas de radios | 1 (por ejemplo 6 / 10 / 16 y nada más) |
| Emojis en navegación y botones | 0 (íconos del proyecto) |
| Gradientes, vidrio, brillos o sombras de adorno sin motivo | 0 |
| Etiquetas distintas para la misma acción ("Guardar", "Aceptar", "OK") | 1 |

Anotaciones para Vue + CSS propio:

- Contar sobre el CSS del componente y los tokens, no a ojo: buscar `#`, `rgb(`, `oklch(` y `border-radius` que no vengan de una variable.
- En Colmena el panal es solo acento: aparece en pocos puntos (marca, el elemento principal), nunca como fondo repetido, patrón de relleno ni decoración de cada tarjeta.
- Un degradé o desenfoque con función real (que el texto se lea sobre una imagen, que la barra fija se vea sobre el contenido) se puede justificar en una línea; sin esa línea, se saca.
- Tres patrones típicos de "hecho por máquina" para buscar a propósito: tarjetas con una raya de color a un lado, texto con degradé en títulos y números, y una fila de tres tarjetas iguales con ícono, título y dos renglones.

## 3. Mirar en cuatro anchos

Abrir la pantalla a **1440, 1024, 768 y 390 px** de ancho. En cada ancho revisar:

- nada se corta, se pisa ni desborda horizontalmente;
- los objetivos táctiles son de 44 px o más a 390 px;
- el elemento principal sigue siendo el que manda;
- los estados de la pregunta 2 siguen entendiéndose.

Si algo falla: corregir y volver a mirar. **Hasta 3 vueltas.** Después de la tercera, parar y reportar lo que quedó sin resolver, con el ancho donde pasa. No seguir pulseando sin fin.

## 4. Cómo reportar

Una línea por pregunta que no dio "sí", los conteos que se pasaron, los anchos mirados y lo que no se pudo verificar. Sin adornos: si todo pasó, decirlo en una frase.
