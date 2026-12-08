<script setup lang="ts">
import { computed } from 'vue'
import { localeIntl, t } from '../i18n'
import { escala, etiquetasVisibles, margenEje, numero, numeroEje, type Grafico } from '../lib/grafico'

const props = defineProps<{ data: Grafico }>()

// Lienzo de barras y líneas (unidades del viewBox): margen izquierdo para los valores del eje, abajo para las etiquetas.
const W = 320
const H = 180
const M = { r: 10, t: 10, b: 24 }
const AH = H - M.t - M.b
// Torta: anillo de radio R y grosor G.
const R = 64
const G = 30
const CIRC = 2 * Math.PI * R

const fmt = (n: number) => numero(n, localeIntl())
const conUnidad = (n: number) => (props.data.unidad ? `${fmt(n)} ${props.data.unidad}` : fmt(n))
const nombreSerie = (i: number) => props.data.series[i].nombre || t('tarjetas.grafico.serie', { n: i + 1 })
const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

const tope = computed(() => escala(Math.max(0, ...props.data.series.flatMap((s) => s.valores))))
// El margen izquierdo sigue al texto más largo de las marcas, ya formateadas en el idioma actual.
const ml = computed(() => margenEje(ticks.value.map((tk) => tk.txt)))
const AW = computed(() => W - ml.value - M.r)
const y = (v: number) => M.t + AH - (v / tope.value) * AH
const ticks = computed(() => [0, tope.value / 2, tope.value].map((v) => ({ v, y: y(v), txt: numeroEje(v, localeIntl(), tope.value) })))
const n = computed(() => props.data.etiquetas.length)
// Con muchas etiquetas no entran enteras: se acortan (la tabla tiene el texto completo).
const largoEtiqueta = computed(() => (n.value > 8 ? 4 : n.value > 4 ? 7 : 12))

const barras = computed(() => {
  const g = AW.value / n.value
  const m = props.data.series.length
  const bw = (g * 0.72) / m
  return props.data.series.flatMap((s, k) =>
    s.valores.map((v, i) => ({
      k,
      x: ml.value + i * g + g * 0.14 + k * bw,
      y: y(v),
      w: Math.max(1, bw - (m > 1 ? 1.5 : 0)),
      h: M.t + AH - y(v),
      titulo: `${props.data.etiquetas[i]} · ${nombreSerie(k)}: ${conUnidad(v)}`,
    })),
  )
})

const xLinea = (i: number) => ml.value + (n.value === 1 ? AW.value / 2 : (i / (n.value - 1)) * AW.value)
const lineas = computed(() =>
  props.data.series.map((s, k) => ({
    k,
    puntos: s.valores.map((v, i) => ({ x: xLinea(i), y: y(v), titulo: `${props.data.etiquetas[i]} · ${nombreSerie(k)}: ${conUnidad(v)}` })),
  })),
)

const etiquetasX = computed(() =>
  etiquetasVisibles(n.value).map((i) => {
    const e = props.data.etiquetas[i]
    if (props.data.tipo === 'lineas') {
      const ancla = i === 0 ? 'start' : i === n.value - 1 ? 'end' : 'middle'
      return { x: xLinea(i), ancla, txt: corta(e, largoEtiqueta.value) }
    }
    return { x: ml.value + (i + 0.5) * (AW.value / n.value), ancla: 'middle', txt: corta(e, largoEtiqueta.value) }
  }),
)

const total = computed(() => props.data.series[0].valores.reduce((a, b) => a + b, 0))
const pct = (v: number) => new Intl.NumberFormat(localeIntl(), { style: 'percent', maximumFractionDigits: 0 }).format(v / total.value)
const porciones = computed(() => {
  let acumulado = 0
  return props.data.series[0].valores.flatMap((v, i) => {
    const largo = (v / total.value) * CIRC
    const desde = acumulado
    acumulado += largo
    return v > 0 ? [{ k: i, dash: `${largo} ${CIRC - largo}`, offset: -desde, titulo: `${props.data.etiquetas[i]}: ${conUnidad(v)} (${pct(v)})` }] : []
  })
})

const leyenda = computed(() => {
  if (props.data.tipo === 'torta') return props.data.etiquetas.map((e, i) => ({ k: i, txt: e, valor: `${conUnidad(props.data.series[0].valores[i])} · ${pct(props.data.series[0].valores[i])}` }))
  return props.data.series.length > 1 ? props.data.series.map((_, k) => ({ k, txt: nombreSerie(k), valor: '' })) : []
})

const tipoTxt = computed(() => t(`tarjetas.grafico.tipo.${props.data.tipo}`))
const resumen = computed(() => {
  const partes = props.data.series.map((s, k) => {
    const vals = s.valores.map((v, i) => `${props.data.etiquetas[i]} ${conUnidad(v)}`).join(', ')
    return props.data.series.length > 1 ? `${nombreSerie(k)}: ${vals}` : vals
  })
  return `${t('tarjetas.grafico.aria', { tipo: tipoTxt.value, titulo: props.data.titulo })}. ${partes.join('; ')}`
})
const columnas = computed(() =>
  props.data.series.length === 1 && !props.data.series[0].nombre ? [t('tarjetas.grafico.valor')] : props.data.series.map((_, k) => nombreSerie(k)),
)
</script>

<template>
  <figure class="grafico ui-card" :data-tipo="data.tipo">
    <figcaption class="top">
      <span class="titulo">{{ data.titulo }}</span>
      <span v-if="data.unidad" class="unidad">{{ data.unidad }}</span>
    </figcaption>

    <svg v-if="data.tipo === 'torta'" class="lienzo torta" viewBox="0 0 180 180" role="img" :aria-label="resumen">
      <circle class="fondo-anillo" cx="90" cy="90" :r="R" :stroke-width="G" />
      <g transform="rotate(-90 90 90)">
        <circle
          v-for="p in porciones"
          :key="p.k"
          :class="['porcion', `s${p.k}`]"
          cx="90"
          cy="90"
          :r="R"
          :stroke-width="G"
          :stroke-dasharray="p.dash"
          :stroke-dashoffset="p.offset"
        ><title>{{ p.titulo }}</title></circle>
      </g>
    </svg>

    <svg v-else class="lienzo" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="resumen">
      <g class="eje">
        <template v-for="tk in ticks" :key="tk.v">
          <line class="guia" :x1="ml" :x2="W - M.r" :y1="tk.y" :y2="tk.y" />
          <text class="valor-eje" :x="ml - 6" :y="tk.y" text-anchor="end" dominant-baseline="middle">{{ tk.txt }}</text>
        </template>
        <text v-for="(e, i) in etiquetasX" :key="i" class="etiqueta-eje" :x="e.x" :y="H - 6" :text-anchor="e.ancla">{{ e.txt }}</text>
      </g>
      <template v-if="data.tipo === 'barras'">
        <rect v-for="(b, i) in barras" :key="i" :class="['barra', `s${b.k}`]" :x="b.x" :y="b.y" :width="b.w" :height="b.h" rx="2"><title>{{ b.titulo }}</title></rect>
      </template>
      <template v-else>
        <g v-for="l in lineas" :key="l.k" :class="`s${l.k}`">
          <polyline class="linea" :points="l.puntos.map((p) => `${p.x},${p.y}`).join(' ')" />
          <circle v-for="(p, i) in l.puntos" :key="i" class="punto" :cx="p.x" :cy="p.y" r="3"><title>{{ p.titulo }}</title></circle>
        </g>
      </template>
    </svg>

    <ul v-if="leyenda.length" class="leyenda">
      <li v-for="x in leyenda" :key="x.k" :class="`s${x.k}`">
        <span class="muestra" aria-hidden="true" />
        <span class="ley-txt">{{ x.txt }}</span>
        <span v-if="x.valor" class="ley-valor">{{ x.valor }}</span>
      </li>
    </ul>

    <details class="datos">
      <summary>{{ t('tarjetas.grafico.verDatos') }}</summary>
      <div class="tabla-caja">
        <table>
          <caption class="sr">{{ data.titulo }}{{ data.unidad ? ` (${data.unidad})` : '' }}</caption>
          <thead>
            <tr>
              <th scope="col">{{ t('tarjetas.grafico.etiqueta') }}</th>
              <th v-for="(c, k) in columnas" :key="k" scope="col">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(e, i) in data.etiquetas" :key="i">
              <th scope="row">{{ e }}</th>
              <td v-for="(s, k) in data.series" :key="k">{{ fmt(s.valores[i]) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </figure>
</template>

<style scoped>
.grafico {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 10px 12px 10px;
  min-width: 0;
  background: var(--surface-2);
}
.top {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.titulo {
  flex: 1;
  min-width: 0;
  font-size: var(--t-md);
  font-weight: 600;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.unidad {
  flex: none;
  font-size: var(--t-sm);
  color: var(--text-2);
}
/* Paleta de series: tokens del tema, cambian solos entre claro y oscuro. */
.s0 { --c: var(--accent); }
.s1 { --c: var(--st-working); }
.s2 { --c: var(--miel); }
.s3 { --c: var(--danger); }
.s4 { --c: var(--text-2); }
.s5 { --c: var(--text-4); }
.lienzo {
  display: block;
  width: 100%;
  max-width: 440px;
  height: auto;
  overflow: visible;
}
.lienzo.torta {
  max-width: 180px;
  justify-self: center;
}
.guia {
  stroke: var(--line-2);
  stroke-width: 1;
  shape-rendering: crispEdges;
}
.valor-eje,
.etiqueta-eje {
  fill: var(--text-2);
  font-size: var(--t-xs);
  font-variant-numeric: tabular-nums;
}
.barra {
  fill: var(--c);
}
.linea {
  fill: none;
  stroke: var(--c);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.punto {
  fill: var(--surface-2);
  stroke: var(--c);
  stroke-width: 2;
}
.fondo-anillo {
  fill: none;
  stroke: var(--line);
}
.porcion {
  fill: none;
  stroke: var(--c);
}
.leyenda {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--t-sm);
  color: var(--text-2);
}
.leyenda li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.muestra {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: var(--r-2);
  background: var(--c);
}
.ley-txt {
  min-width: 0;
  overflow-wrap: anywhere;
}
.ley-valor {
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.datos summary {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: var(--t-sm);
  color: var(--text-2);
  cursor: pointer;
  touch-action: manipulation;
  border-radius: var(--r-sm);
}
.datos summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .datos summary:hover {
    color: var(--text);
  }
}
.tabla-caja {
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
table {
  border-collapse: collapse;
  font-size: var(--t-sm);
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: 4px 12px 4px 0;
  text-align: left;
  border-bottom: 1px solid var(--line);
}
td {
  text-align: right;
}
thead th {
  color: var(--text-2);
  font-weight: 500;
}
tbody th {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
