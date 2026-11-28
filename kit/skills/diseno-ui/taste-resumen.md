# Taste Skill: resumen propio

Resumen con palabras propias de la skill Taste Skill (`design-taste-frontend`), https://github.com/Leonxlnx/taste-skill, licencia MIT, Copyright (c) 2026 Leonxlnx, commit 952435f63acece7d2fcb4b4d3c1786c1c43603e0. No es una copia: el texto original y varias de sus referencias no están en `fuentes/` (ver `ORIGEN.md`). Sirve para sitios y landings; para pantallas de la app usar `control-anti-slop.md`.

Idea central: el sitio que publicaría una buena empresa. Dice claro qué vende, muestra lo real en cada pantalla y se ve hecho para ese cliente, ni de plantilla ni como obra de arte.

## Reglas que más pesan

- Ninguna imagen lleva epígrafe ni descripción debajo; los créditos van en una sola línea al pie.
- Todo visual se dibuja de verdad (nunca un recuadro vacío) a 1440, 1024, 768 y 390 px.
- Una sección por pantalla: el hero solo en la primera, cada sección ocupa una o dos pantallas, sin que asome el título de la siguiente.
- Bordes izquierdo y derecho del contenido iguales.
- Los elementos con enlace responden al puntero (la tarjeta sube un poco, la foto se agranda apenas dentro de su marco, los botones se hunden al apretar). Sin inclinaciones, carruseles ni pestañas automáticas. El hero entra una vez al cargar y la página tiene uno o dos momentos destacados.
- Fotos reales donde correspondan, íconos reales a todo color (el de la herramienta de verdad, nunca uno dibujado parecido).
- Efectos pesados y escenas solo para productos técnicos (software, IA, herramientas de desarrollo, juegos, hardware); un café, una panadería o un comercio de barrio se resuelve con fotos, color plano y tipografía.
- Direcciones solo con calle y barrio, sin número, código postal ni coordenadas; sin teléfonos en formato real ni números de registro.

## El tipo de negocio decide todo

Primero se escribe de qué tipo es el sitio, y de ahí salen el plan, los recursos y los efectos permitidos.

| Tipo | Ejemplos | Lleva el peso |
| --- | --- | --- |
| Software | app, SaaS, IA, herramienta de desarrollo | su propia interfaz mostrada de verdad, no un panel genérico |
| Juego | estudio que lanza un juego | el nombre, una frase de lanzamiento y su mundo como imagen a pantalla completa |
| Hardware | un dron, un teclado | sus fotos (o de algo del mismo tipo, avisando que son de relleno) |
| Producto físico | una silla, una bici | el producto grande y entero, una imagen distinta por sección, cada promesa del título mostrada |
| Servicio | clínica, estudio, oficio | personas, espacios y trabajo en fotos |
| Lugar | café, panadería, alojamiento, comercio | muchas fotos (de 12 a 20 en la página completa), el bloque de cómo llegar en la segunda pantalla |

Un objeto o imagen no sostiene toda la página: abre el hero y, como mucho, dos secciones más.

## Chequeo de cierre

- Primera pantalla: dice qué se vende, para quién o dónde, con un dato duro; el hero la llena sola con su botón principal adentro.
- Una sección por pantalla, bordes iguales, sin scroll lateral.
- Sin epígrafes, sin textos de relleno ni direcciones de ejemplo a la vista.
- Un solo juego de botones, un estilo de tarjeta, una escala de radios, un estilo de enlace; una escala de títulos con sus tipografías cargadas; contraste de texto suficiente.
- Titulares que nombran cosas, botones con verbo y objeto, a lo sumo dos acciones en el hero, un dato dicho siempre igual.
- Teclado y cabecera: controles con nombre, texto alternativo, etiquetas visibles, títulos sin saltos de nivel, enlace de salto que se ve al primer Tab.
- Movimiento: nada se mueve solo por hacer scroll (salvo un momento destacado dentro de su sección); lo que se mueve más de 5 s tiene botón de pausa; con movimiento reducido todo queda quieto y nada queda oculto.
- Rapidez: sin filas en rojo en el chequeo de peso, contextos y saltos de diseño.
- En 820, 768, 390 y 320 px: sin superposiciones, toques de 44 px, una columna a 390 px.
- A ojo, comparado con sitios de referencia de empresas serias, se lee profesional: nada torcido, cortado ni superpuesto; el hero es el trabajo, no un clima.

## Qué no hacer

- Tarjetas o secciones que aparecen con fundido al hacer scroll, paralaje en texto, secuestro del scroll, parpadeos al azar.
- Fotos de banco de imágenes presentadas como del cliente; opiniones, citas, clientes o cifras inventados; logos dibujados imitando los reales.
- Violeta o lavanda como color propio del diseño.
- Copiar código, textos, imágenes o el efecto firma de un sitio de referencia.

## Referencias que sí están copiadas

En `fuentes/taste-skill/references/`: `system.md` (tokens, grilla, botones, navegación), `layout-v4.md` (alturas, bordes, heroes y tipografía), `gate.md` (chequeo final), `icons.md`, `diagrams.md`, `moments.md` y `perf.md`. Nombran scripts y plantillas de Taste que no están copiados: tomar solo las reglas de texto.
