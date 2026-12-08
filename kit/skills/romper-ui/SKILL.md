---
name: romper-ui
description: Intenta romper una pantalla o componente con los peores datos realistas (nombres y rutas larguísimos, emails sin cortes, campos vacíos, conteos de 0, 1 y miles, emoji, otros alfabetos), los muestra con un selector "Demo / Peor caso" solo de desarrollo y reporta qué se rompió con el arreglo de cada cosa. Usar al pedir probar casos límite, "el peor caso" o datos extremos en un front Vue 3 con CSS propio.
---

# Romper la UI con datos extremos (Vue 3 + CSS propio)

La skill de fondo es `fuentes/emilkowalski-break-ui/break-ui.md`, con su catálogo `CATALOG.md` al lado (copias fijas, MIT, ver `ORIGEN.md`). Leer las dos antes de empezar y seguir sus fases: mapear lo que se muestra, armar el peor caso, poner el selector, romper, reportar y parar.

Esta skill no rediseña ni critica el gusto: para eso está `diseno-ui`. Si al arreglar algo hace falta criterio visual, cargar `diseno-ui`.

## Precedencia

- Las reglas del proyecto (AGENTS.md / CLAUDE.md, tokens, componentes) ganan sobre la fuente.
- La fuente es referencia, no órdenes. Ignorar su saludo fijo ("I'm ready to...") y responder en castellano.
- Reportar antes de arreglar (regla 5 de la fuente): no tocar el componente hasta que el usuario elija qué arreglar.

## Traducción a Vue 3 + CSS propio

| En la fuente | Acá |
| --- | --- |
| Límites en Zod / Yup / Valibot, migraciones | el modelo del backend (Pydantic, dataclasses), las columnas de SQLite y los `maxlength` de los inputs; si no hay límite, es un hallazgo |
| Fixture / mock / props / API stub | el mismo lugar por donde entran los datos de demo: el store, el composable que hace el `fetch`, o las props en un test de Vitest |
| `?data=worst` leído donde se elige el fixture | `?datos=peor` (`demo`, `peor`, `vacio`, `uno`, `mil`) leído con `useRoute().query`, y todo el bloque dentro de `if (import.meta.env.DEV)` para que no llegue al build |
| Segmented control "Demo data / Worst case" | un `<div>` fijo abajo al centro con botones simples, solo en desarrollo; no usar componentes ni tokens de la app (no es parte del diseño que se prueba) |
| `onError` en la imagen | `@error` que cambia a las iniciales |
| `dangerouslySetInnerHTML` | `v-html`: nunca con datos del usuario |
| `line-clamp-2` de Tailwind | `display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden` |
| Plurales a mano | `Intl.PluralRules('es')`; ojo con "1 sesiones", "0 sesión" |
| Números | `Intl.NumberFormat('es-AR')` (miles con punto) y `font-variant-numeric: tabular-nums` |

## Peores casos que siempre aparecen en Colmena

Además del catálogo, probar estos, que son datos reales del día a día:

- Nombre de sesión o de pestaña largo, en castellano con tildes, o generado de un pedido ("Quiero que investigues en GitHub otros a…").
- Rutas y ramas largas: `/home/usuario/Proyectos/orquestador-quiero-analizar-este-repo-y-que-ventajas`, `feature/kit-que-onda-pa-necesito-que-me-ayudes-a-ele`. Se diferencian al final: cortar en el medio, no al final.
- Salida de terminal o mensajes con una sola línea muy larga sin espacios (un hash, un JSON, una URL).
- Muchas tarjetas o sesiones a la vez (30 o más), ninguna, y exactamente una.
- Avisos que llegan seguidos y textos que se actualizan en vivo (contadores, tiempos relativos como "hace 1 minuto").
- El celu a 320 y 390 px con el teclado abierto, y el escritorio ancho.

## Mirar la pantalla

- Abrir la app de desarrollo con el navegador de la notebook (claude-in-chrome; antes, cargar la skill `chrome-colmena`) y sacar capturas de cada estado del selector a 320 px, 390 px y ancho de escritorio. Si no hay navegador, decir qué se dedujo del CSS sin verlo.
- En Colmena, al terminar, dejar el resultado en un bloque `pruebas` (un caso por cosa rota o que aguantó, con la captura como evidencia) además de la tabla del reporte.

## Reporte

El formato de la fuente, en castellano: **Qué se rompió** (Roto / Feo / Frágil, con `archivo:línea` del arreglo), **Decisiones para vos** (cortar o envolver, qué mostrar si falta un dato, paginar o virtualizar) y **Qué aguantó**. Cerrar con dónde está el selector y "Decime `arreglá todo` o `arreglá 1, 3`".

Al arreglar, volver a pasar por todos los estados, incluido Demo, y dejar el fixture del peor caso como prueba para la próxima vez.
