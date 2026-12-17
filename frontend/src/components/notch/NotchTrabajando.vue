<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { t } from '../../i18n'
import { estadoAnilloDeSesion } from '../../lib/anilloVivo'
import { cmpActividadDesc, type SesionNotch } from '../../lib/notchCeldas'
import { ordenarConHijas, tituloDeMadre } from '../../lib/notchHijas'
import AvatarAnillo from '../AvatarAnillo.vue'
import NotchHijaMarca from './NotchHijaMarca.vue'
import NotchLugar from './NotchLugar.vue'
import { fundirTexto, rodarNumero } from '../../lib/notchMovimientoPanel'
import { pasoEnPalabras } from '../../lib/notchPaso'
import { ago } from '../../lib/time'
import { isSoft, useGsap } from '../../motion'
import { bloquesDebajo, seVe, usarDesplegable, usarFilasAnimadas } from './notchDesplegable'

const MAX_TRABAJANDO = 4
const MAX_TERMINADAS = 2

const props = defineProps<{ sesiones: SesionNotch[]; now: number }>()
const emit = defineEmits<{ 'abrir-sesion': [sid: string] }>()

const { run } = useGsap()

type Linea = { texto: string; avance: string | null; falla: boolean }
type Fila = { sesion: SesionNotch; tipo: 'trabajando' | 'termino'; linea: Linea; nivel?: number }

const lineaDe = (s: SesionNotch): Linea =>
  s.estado === 'termino' ? { texto: s.hizo || s.linea, avance: null, falla: false } : pasoEnPalabras(s.paso, s.linea, s.subagentes)

const filas = computed<(Fila & { nivel: number })[]>(() => {
  const de = (estado: 'trabajando' | 'termino', max: number) =>
    props.sesiones
      .filter((s) => s.estado === estado)
      .sort(cmpActividadDesc)
      .slice(0, max)
      .map((sesion) => ({ sesion, tipo: estado, linea: lineaDe(sesion) }))
  return ordenarConHijas([...de('trabajando', MAX_TRABAJANDO), ...de('termino', MAX_TERMINADAS)], (f) => f.sesion).map((x) => ({ ...x.sesion, nivel: x.nivel }))
})

const todas = computed(() => ordenarConHijas([...props.sesiones].sort(cmpActividadDesc)))

const madreDe = (s: SesionNotch) => tituloDeMadre(s, props.sesiones)
const hayLink = computed(() => props.sesiones.length > filas.value.length)
const visible = computed(() => filas.value.length > 0 || hayLink.value)

// Lo que se ve de cada fila: cambia a mitad del fundido, no antes, para que el texto viejo salga entero.
const mostrado = reactive(new Map<string, Linea>())
const elLinea = new Map<string, HTMLElement>()
const elAvance = new Map<string, HTMLElement>()

const refDe = (m: Map<string, HTMLElement>, sid: string) => (el: unknown) => {
  if (el instanceof HTMLElement) m.set(sid, el)
  else m.delete(sid)
}

watch(
  filas,
  (lista) => {
    const soft = isSoft()
    const vivas = new Set(lista.map((f) => f.sesion.session_id))
    for (const sid of [...mostrado.keys()]) if (!vivas.has(sid)) mostrado.delete(sid)
    for (const { sesion, linea } of lista) {
      const sid = sesion.session_id
      const antes = mostrado.get(sid)
      if (!antes) {
        mostrado.set(sid, { ...linea })
        continue
      }
      const poner = () => mostrado.set(sid, { ...linea })
      const mismoTexto = antes.texto === linea.texto && (antes.avance === null) === (linea.avance === null)
      if (mismoTexto && antes.avance === linea.avance) {
        if (antes.falla !== linea.falla) poner()
        continue
      }
      const avance = elAvance.get(sid)
      const el = elLinea.get(sid)
      // Si solo cambia el número del avance, rueda el número; si cambia lo que hace, se funde la línea entera.
      if (mismoTexto && avance && seVe(avance)) run(() => rodarNumero(avance, soft, poner))
      else if (el && seVe(el)) run(() => fundirTexto(el, poner, soft))
      else poner()
    }
  },
  { immediate: true },
)

const linea = (f: Fila): Linea => mostrado.get(f.sesion.session_id) ?? f.linea

/** Sin paso propio la línea es el título otra vez (`doing || title`): no se repite. */
const normal = (x: string) => x.trim().toLocaleLowerCase()
const repite = (titulo: string, texto: string) => normal(texto) === normal(titulo)

const raiz = ref<HTMLElement | null>(null)
const lista = ref<HTMLElement | null>(null)
const flecha = ref<SVGElement | null>(null)
const todasAbiertas = ref(false)
const { montado: todasMontadas } = usarDesplegable({
  abierto: todasAbiertas,
  bloque: lista,
  flecha,
  vecinos: () => bloquesDebajo(raiz.value),
})

/** Lo que se corre cuando entra o sale una fila: las otras filas, el link y los bloques de abajo. */
function hermanos(): HTMLElement[] {
  const propias = raiz.value ? [...raiz.value.querySelectorAll<HTMLElement>('[data-fila], .ver-todas, [data-lista-todas]')] : []
  return [...propias, ...bloquesDebajo(raiz.value)]
}

const { entrar, salir } = usarFilasAnimadas(hermanos)
</script>

<template>
  <section v-if="visible" ref="raiz" class="trabajando" data-bloque="trabajando">
    <h3 v-if="filas.length" class="sec-titulo">{{ t('notch.trabajando.titulo') }}</h3>
    <TransitionGroup tag="div" class="filas" :css="false" @enter="entrar" @leave="salir">
      <button
        v-for="f in filas"
        :key="f.sesion.session_id"
        type="button"
        class="fila notch-toque"
        :data-fila="f.tipo"
        :data-sid="f.sesion.session_id"
        :aria-label="t('notch.trabajando.abrir', { titulo: f.sesion.titulo })"
        @click="emit('abrir-sesion', f.sesion.session_id)"
      >
        <AvatarAnillo
          class="punto"
          :id="f.sesion.pane_id"
          :estado="estadoAnilloDeSesion(f.sesion).estado"
          :urgente="estadoAnilloDeSesion(f.sesion).urgente"
          :size="16"
        />
        <span class="col">
          <NotchLugar :sesion="f.sesion" :madre="f.nivel === 0 ? madreDe(f.sesion) : null" />
          <span class="renglon">
            <NotchHijaMarca v-if="f.nivel > 0 && madreDe(f.sesion)" :madre="madreDe(f.sesion)!" />
            <span class="nombre" :class="{ sola: repite(f.sesion.titulo, linea(f).texto) }">{{ f.sesion.titulo }}</span>
            <span :ref="refDe(elLinea, f.sesion.session_id)" class="linea">
              <span v-if="!repite(f.sesion.titulo, linea(f).texto)" class="paso">{{ linea(f).texto }}</span>
              <span
                v-if="linea(f).avance"
                :ref="refDe(elAvance, f.sesion.session_id)"
                class="avance"
                :class="{ falla: linea(f).falla }"
              >{{ linea(f).avance }}</span>
            </span>
          </span>
        </span>
        <span class="cuando">{{ ago(f.sesion.last_activity, now) }}</span>
      </button>
    </TransitionGroup>
    <div v-if="hayLink" class="mas">
      <button
        type="button"
        class="ver-todas notch-toque"
        :aria-expanded="todasAbiertas"
        @click="todasAbiertas = !todasAbiertas"
      >
        <span>{{
          todasAbiertas ? t('notch.trabajando.ocultarTodas') : t('notch.trabajando.verTodas', { n: sesiones.length }, sesiones.length)
        }}</span>
        <svg ref="flecha" class="flecha" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>
      </button>
      <div v-if="todasMontadas" ref="lista" class="todas" data-lista-todas>
        <button
          v-for="x in todas"
          :key="x.sesion.session_id"
          type="button"
          class="compacta notch-toque"
          :aria-label="t('notch.trabajando.abrir', { titulo: x.sesion.titulo })"
          @click="emit('abrir-sesion', x.sesion.session_id)"
        >
          <AvatarAnillo
            class="punto"
            :id="x.sesion.pane_id"
            :estado="estadoAnilloDeSesion(x.sesion).estado"
            :urgente="estadoAnilloDeSesion(x.sesion).urgente"
            :size="16"
          />
          <span class="col">
            <NotchLugar :sesion="x.sesion" :madre="x.nivel === 0 ? madreDe(x.sesion) : null" />
            <span class="renglon">
              <NotchHijaMarca v-if="x.nivel > 0 && madreDe(x.sesion)" :madre="madreDe(x.sesion)!" />
              <span class="nombre" :class="{ sola: repite(x.sesion.titulo, lineaDe(x.sesion).texto) }">{{ x.sesion.titulo }}</span>
              <span v-if="!repite(x.sesion.titulo, lineaDe(x.sesion).texto)" class="paso">{{ lineaDe(x.sesion).texto }}</span>
            </span>
          </span>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.trabajando {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2px;
}
/* Mismo título que Te toca y Hoy; el aire de arriba separa la sección de la anterior. */
.sec-titulo {
  margin: 0;
  padding: 14px 4px 4px;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--text-2);
}
.filas {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
}
.fila,
.compacta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
  min-height: 36px;
  margin: 0;
  padding: 0 8px;
  font: inherit;
  text-align: left;
  color: var(--text);
  background: none;
  border: 0;
  border-radius: var(--r-md);
}
.fila:hover,
.compacta:hover {
  background: var(--surface-hover);
}
.fila:focus-visible,
.compacta:focus-visible,
.ver-todas:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
/* La marca de cada fila ocupa 16 px, como la de Hoy: los textos de las dos secciones arrancan en la misma línea. */
.punto {
  flex: none;
}
.nombre {
  flex: none;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-md);
  font-weight: 500;
}
/* Columna: el lugar (chico y gris) arriba y, abajo, el título con su paso. */
.col {
  display: grid;
  flex: 1;
  min-width: 0;
}
.renglon {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.fila,
.compacta {
  padding-top: 3px;
  padding-bottom: 3px;
}
/* Sin paso al lado, el título usa el lugar que queda. */
.nombre.sola {
  flex: 0 1 auto;
  max-width: none;
}
.linea {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.paso {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.compacta .paso {
  flex: 1;
}
.avance {
  flex: none;
  display: inline-block;
  font-size: var(--t-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
}
.avance.falla {
  color: var(--st-blocked);
}
.cuando {
  flex: none;
  margin-left: auto;
  font-size: var(--t-xs);
  font-variant-numeric: tabular-nums;
  color: var(--text-4);
  white-space: nowrap;
}
.mas {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.ver-todas {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin: 0;
  padding: 0 8px;
  font: inherit;
  font-size: var(--t-xs);
  color: var(--text-3);
  background: none;
  border: 0;
  border-radius: var(--r-pill);
}
.ver-todas:hover {
  color: var(--text);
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
.todas {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1px;
  max-height: 180px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  margin: 2px 0 0;
  padding: 4px;
  /* Lista con scroll propio: un fondo apenas distinto marca dónde termina, sin aro. */
  border-radius: var(--r-lg);
  background: var(--surface);
}
.compacta {
  min-height: 32px;
}
</style>
