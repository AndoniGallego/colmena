# Momentos de microinteracción

Valores de referencia para los pequeños momentos de una pantalla: apretar, copiar, contar, fallar, terminar. Son puntos de partida, no leyes: si el proyecto ya tiene curvas y duraciones en sus tokens, esas ganan.

Base: la galería UI Moments (MIT, Copyright 2026 guanmo-ai), https://github.com/guanmo-ai/ui-moments, en especial `gallery/originals/actions.html` y su README. Los valores se releyeron de ahí; el texto es propio.

## Curvas

```css
:root {
  --spring: cubic-bezier(.3, 1.45, .5, 1);  /* pasa un poco de largo y vuelve: entradas con vida */
  --ease: cubic-bezier(.16, 1, .3, 1);      /* arranca rápido y frena suave: salidas y trazos */
}
```

## Tabla

| Momento | Qué pasa | Valores |
| --- | --- | --- |
| Presionar | El botón se achica mientras está apretado | `:active { scale: .95 }`, transición de 100 ms |
| Copiar | El texto cambia a "Copiado", el ícono pasa a un check que se dibuja y a los 1600 ms vuelve a lo anterior | trazo con `stroke-dasharray` + `stroke-dashoffset` a 0 en 350 ms con `--ease` (y 100 ms de espera); vuelta con `setTimeout` de 1600 ms; el aviso va en una región `aria-live="polite"` |
| Contador | El número cambia rodando, no de golpe | 380 ms; con `tabular-nums` para que no salte el ancho |
| Error | El campo o la caja se sacude y queda marcado | 420 ms, desplazamiento horizontal de -9, 8, -6 y 4 px y vuelta a 0; además del color, un texto que diga qué pasó |
| Éxito | Un pulso corto sobre el elemento | 320 ms, escala que sube un poco y vuelve a 1 |
| Progreso | Avanza y frena hacia el final; se cancela tocando de nuevo | tramo final más lento (por ejemplo, el último 20 % a la mitad de velocidad); la etiqueta pasa a "Cancelar"; al cancelar vuelve al inicio y avisa "Cancelado" |
| Pieza que sale del botón (enviar, me gusta) | Algo sale del botón y la vuelta se anima aparte | salida de unos 560 ms, regreso de unos 480 ms con `--spring`; no bloquear el botón más de lo que dura |

## Reglas de uso

- Animar solo `transform`, `scale`, `translate`, `opacity` y el trazo SVG. Nunca ancho ni alto.
- Cada momento dura menos de un segundo, salvo los que esperan algo real (progreso).
- Solo uno por acción: si el botón ya cambió de texto, no sumar además rebote y confeti.
- **Movimiento reducido**: con `@media (prefers-reduced-motion: reduce)` se apagan las animaciones (duración 0), pero el estado se entiende igual: el texto cambia a "Copiado", el check aparece de golpe, el error se ve por el color y el mensaje. Probarlo prendiendo esa opción.
- Todo cambio de estado importante se anuncia con `aria-live`, no solo con un efecto visual.
- Si el usuario vuelve a tocar durante el momento, cortar el temporizador anterior (`clearTimeout`) y arrancar de nuevo.

## En Vue 3

- Estado del momento en un `ref` (`'idle' | 'done'`), con clases o `data-state` en CSS; el `setTimeout` se limpia en `onBeforeUnmount`.
- Entradas y salidas de un elemento con `<Transition>`; trazos y sacudidas con CSS (`@keyframes`) o `element.animate()` para valores calculados.
- Los detalles de presionar, íconos y entradas están en `fuentes/make-interfaces-feel-better/`.
