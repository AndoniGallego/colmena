<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { t } from '../../i18n'
import type { AvisoFuente } from '../../lib/notchHoy'
import { enfocarBarra } from '../../state/notchBarra'
import { avisos, ayerAbierto, cargarDiario, diario, errorAbrir, estado, refrescarDiario, renglones, tocable, tocarRenglon } from '../../state/notchHoy'
import { bloquesDebajo, usarDesplegable, usarFilasAnimadas } from './notchDesplegable'

const ESQUELETOS = 3

onMounted(() => void cargarDiario())

const ayer = computed(() => diario.value?.ayer ?? [])
const hayAyer = computed(() => ayer.value.length > 0)

const raiz = ref<HTMLElement | null>(null)
const ayerEl = ref<HTMLElement | null>(null)
const flecha = ref<SVGElement | null>(null)

/** Lo que se corre cuando Ayer se despliega o un renglón entra o sale: lo de abajo, adentro y afuera de Hoy. */
function debajo(): HTMLElement[] {
  const propios = raiz.value
    ? [...raiz.value.querySelectorAll<HTMLElement>('[data-renglon], .vacio, .armando, [data-sin-diario], .fuentes, .aviso-diario, .error-hecho')]
    : []
  return [...propios, ...bloquesDebajo(raiz.value)]
}

const { montado: ayerMontado } = usarDesplegable({ abierto: ayerAbierto, bloque: ayerEl, flecha, vecinos: debajo })

function nombreFuente(f: string): string {
  const clave = `notch.hoy.fuente.${f}`
  const n = t(clave)
  return n === clave ? f : n
}

function textoFuente(a: AvisoFuente): string {
  const fuente = nombreFuente(a.fuente)
  if (a.estado === 'fallo') return t('notch.hoy.noRespondio', { fuente })
  if (a.estado === 'cargando') return t('notch.hoy.cargando', { fuente })
  return t('notch.hoy.sinConfigurar', { fuente })
}

function reintentar() {
  void refrescarDiario()
}

// ---------- movimiento de los renglones ----------
const { entrar, salir } = usarFilasAnimadas(debajo)
</script>

<template>
  <section ref="raiz" class="hoy" data-bloque="hoy">
    <div class="cabeza">
      <h3 class="sec-titulo">{{ t('notch.hoy.titulo') }}</h3>
      <button
        v-if="hayAyer"
        type="button"
        class="ver-ayer notch-toque"
        :aria-expanded="ayerAbierto"
        @click="ayerAbierto = !ayerAbierto"
      >
        <span>{{ ayerAbierto ? t('notch.hoy.ocultarAyer') : t('notch.hoy.verAyer') }}</span>
        <svg ref="flecha" class="flecha" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>
      </button>
    </div>
    <div class="caja">
      <div v-if="ayerMontado && hayAyer" ref="ayerEl" class="ayer" data-ayer>
        <p class="ayer-titulo">{{ t('notch.hoy.ayer') }}</p>
        <p v-for="(a, i) in ayer" :key="i" class="ayer-renglon">
          <span>{{ a.texto }}</span>
          <span v-if="a.estado" class="ayer-estado">{{ a.estado }}</span>
        </p>
      </div>

      <TransitionGroup v-if="estado === 'listo'" tag="ul" class="renglones" :css="false" @enter="entrar" @leave="salir">
        <li v-for="r in renglones" :key="r.id" class="renglon" :class="`t-${r.tipo}`" :data-renglon="r.id">
          <svg v-if="r.tipo === 'mr'" class="marca mr" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="4.5" cy="3.5" r="1.5" />
            <circle cx="4.5" cy="12.5" r="1.5" />
            <circle cx="11.5" cy="12.5" r="1.5" />
            <path d="M4.5 5v6M11.5 11V7.5a2 2 0 0 0-2-2H7.5" />
          </svg>
          <span v-else class="marca punto" aria-hidden="true" />
          <button
            v-if="tocable(r)"
            type="button"
            class="texto tocable notch-toque"
            :title="r.texto"
            @click="tocarRenglon(r)"
          >{{ r.texto }}</button>
          <span v-else class="texto" :title="r.texto">{{ r.texto }}</span>
        </li>
      </TransitionGroup>
      <div v-else-if="estado === 'armando'" class="armando">
        <p class="nota-estado">{{ t('notch.hoy.armando') }}</p>
        <span v-for="i in ESQUELETOS" :key="i" class="esqueleto" :style="{ '--largo': `${92 - i * 17}%` }" data-esqueleto />
      </div>
      <button v-else-if="estado === 'vacio'" type="button" class="vacio notch-toque" @click="enfocarBarra++">
        {{ t('notch.hoy.vacio') }} <b>{{ t('notch.hoy.vacioPregunta') }}</b>
      </button>
      <p v-else class="sin-diario" data-sin-diario>
        <span>{{ t('notch.hoy.sinDiario') }}</span>
        <button type="button" class="reintentar notch-toque" @click="reintentar">{{ t('notch.hoy.reintentar') }}</button>
      </p>

      <p v-if="errorAbrir" class="error-hecho" role="alert" data-error-abrir>{{ t('notch.hoy.errAbrir') }}</p>
      <ul v-if="estado !== 'sin-diario' && avisos.length" class="fuentes">
        <li v-for="a in avisos" :key="a.fuente" :data-fuente="a.fuente" :class="`f-${a.estado}`">
          <span>{{ textoFuente(a) }}</span>
          <template v-if="a.estado === 'fallo'">
            <span class="sep" aria-hidden="true"> · </span>
            <button type="button" class="reintentar notch-toque" @click="reintentar">{{ t('notch.hoy.reintentar') }}</button>
          </template>
        </li>
      </ul>
      <p v-if="diario?.aviso" class="aviso-diario">{{ diario.aviso }}</p>
    </div>
  </section>
</template>

<style scoped>
.hoy {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}
/* Mismo título que Te toca y Trabajando; "Ver ayer" a la derecha, en su renglón. */
.cabeza {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 0 4px 4px;
}
.sec-titulo {
  margin: 0;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--text-2);
}
.ver-ayer {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin: -8px 0;
  padding: 0 8px;
  font: inherit;
  font-size: var(--t-xs);
  color: var(--text-3);
  background: none;
  border: 0;
  border-radius: var(--r-pill);
}
.ver-ayer:hover {
  color: var(--text);
}
.ver-ayer:focus-visible,
.tocable:focus-visible,
.tilde:focus-visible,
.vacio:focus-visible,
.reintentar:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.flecha {
  width: 10px;
  height: 10px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
/* Sin caja: los renglones van sueltos, alineados con las filas de Trabajando (marca de 16 px a 8 px del borde). */
.caja {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  padding: 0 8px;
}
.ayer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
  margin-bottom: 4px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--line-2);
}
.ayer-titulo {
  margin: 0 0 2px;
  font-size: var(--t-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-3);
}
.ayer-renglon {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.4;
  color: var(--text-3);
}
.ayer-estado {
  color: var(--text-4);
}
.ayer-estado::before {
  content: ' · ';
}
.renglones {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.renglon {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 32px;
}
/* La marca dice qué es (un MR, o un punto para lo demás), callada: el texto es lo que se lee. */
.marca {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--text-3);
}
.marca.mr {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.marca.punto {
  display: grid;
  place-items: center;
}
.marca.punto::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: var(--r-circulo);
  background: var(--text-4);
}
.texto {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
  color: var(--text-2);
}
.tocable {
  align-self: stretch;
  margin: 0 -8px 0 -6px;
  padding: 0 8px 0 6px;
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  background: none;
  border: 0;
  border-radius: var(--r-sm);
}
.tocable:hover {
  color: var(--text);
  background: var(--surface-hover);
}
.armando {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 7px;
  padding: 2px 0 4px;
}
.nota-estado {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.esqueleto {
  display: block;
  width: var(--largo, 80%);
  height: 10px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--text) 8%, transparent);
}
.vacio {
  margin: 0 -8px;
  padding: 8px;
  font: inherit;
  font-size: var(--t-sm);
  text-align: left;
  color: var(--text-3);
  background: none;
  border: 0;
  border-radius: var(--r-sm);
}
.vacio b {
  font-weight: 600;
  color: var(--text);
}
.vacio:hover {
  background: var(--surface-hover);
}
.sin-diario {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-2);
}
.reintentar {
  margin: 0;
  padding: 0 2px;
  font: inherit;
  font-size: inherit;
  color: var(--text-2);
  background: none;
  border: 0;
  border-radius: var(--r-xs);
  text-decoration: underline;
  text-decoration-color: var(--line-2);
  text-underline-offset: 3px;
}
.reintentar:hover {
  color: var(--text);
}
.fuentes {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
  margin: 4px 0 0;
  padding: 6px 0 0;
  list-style: none;
  border-top: 1px solid var(--line);
}
.fuentes li {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: var(--t-xs);
  color: var(--text-4);
}
.fuentes .f-fallo {
  color: var(--st-blocked);
}
.fuentes .f-fallo .reintentar {
  font-size: var(--t-xs);
  color: inherit;
}
.sep {
  color: var(--text-4);
}
.aviso-diario,
.error-hecho {
  margin: 2px 0 0;
  font-size: var(--t-xs);
  color: var(--text-4);
}
.error-hecho {
  color: var(--st-blocked);
}
</style>
