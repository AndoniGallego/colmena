<script lang="ts">
/** El último pedido de `enfocarBarra` ya atendido: sobrevive a que la barra se desmonte y se vuelva a montar. */
let atendido = 0
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n'
import { autosizeArea } from '../../lib/autosize'
import type { SesionNotch } from '../../lib/notchCeldas'
import { gruposDestino } from '../../lib/notchBarra'
import { tituloDeMadre } from '../../lib/notchHijas'
import { DUR, fundirTexto } from '../../lib/notchMovimientoPanel'
import { gsap, isSoft, useGsap } from '../../motion'
import { cerrarPanel, modo, sesiones } from '../../state/notch'
import { alAbrirPanel, cambiarDestino, destino, enfocarBarra, mandarBarra, textoBarra } from '../../state/notchBarra'
import NotchHijaMarca from './NotchHijaMarca.vue'
import NotchToast, { type TipoToast } from './NotchToast.vue'
import { seVe } from './notchDesplegable'

/** Tres renglones del campo (18 px cada uno) más su padding. */
const ALTO_MAX_CAMPO = 72

const props = withDefaults(defineProps<{ sinConexion?: boolean }>(), { sinConexion: false })

const { run } = useGsap()

const campo = ref<HTMLTextAreaElement | null>(null)
const chip = ref<HTMLButtonElement | null>(null)
const chipTexto = ref<HTMLElement | null>(null)
const menu = ref<HTMLElement | null>(null)

// Al abrir el panel: el destino que dice el backend (la última sesión que Ando miró). Va antes que el chip, así
// abre mostrando ese destino sin fundido.
const menuAbierto = ref(false)
watch(
  modo,
  (m) => {
    if (m === 'panel') void alAbrirPanel()
    else menuAbierto.value = false
  },
  { immediate: true },
)

const sesionDestino = computed(() => sesiones.value.find((s) => s.session_id === destino.value) ?? null)
const hayTexto = computed(() => textoBarra.value.trim().length > 0)

const etiquetaChip = computed(() => {
  const s = sesionDestino.value
  return s ? t('notch.barra.destino', { sesion: s.titulo }) : t('notch.barra.sinDestino')
})
// El chip ya dice a quién va: el placeholder no repite el nombre de la sesión.
const placeholder = computed(() => (sesionDestino.value ? t('notch.barra.placeholder') : t('notch.barra.placeholderSinDestino')))
/** El punto del chip: el color del estado de la sesión destino, */
const puntoChip = computed(() => `e-${sesionDestino.value?.estado ?? 'idle'}`)

// El texto del chip cambia a mitad del fundido (5.7.7), al elegir otra sesión.
const chipMostrado = ref(etiquetaChip.value)
/** El nombre accesible empieza con lo que se lee en el chip (sin la flecha), para que se lo pueda nombrar por voz. */
const nombreChip = computed(() => t('notch.barra.elegirDestino', { destino: chipMostrado.value.replace(/^→\s*/, '') }))
watch(etiquetaChip, (nuevo) => {
  const el = chipTexto.value
  if (!el || !seVe(el)) {
    chipMostrado.value = nuevo
    return
  }
  run(() => fundirTexto(el, () => (chipMostrado.value = nuevo), isSoft()))
})

// ---------- campo ----------
function ajustarAlto() {
  if (campo.value) autosizeArea(campo.value, ALTO_MAX_CAMPO)
}
watch(textoBarra, () => void nextTick(ajustarAlto), { flush: 'post' })

function enfocar() {
  atendido = enfocarBarra.value
  void nextTick(() => {
    const el = campo.value
    if (!el || el.disabled) return
    el.focus()
    const fin = el.value.length
    el.setSelectionRange(fin, fin)
  })
}
watch(enfocarBarra, enfocar)

onMounted(() => {
  ajustarAlto()
  if (enfocarBarra.value > atendido) enfocar()
})

function onTecla(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void mandar()
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    if (menuAbierto.value) cerrarMenu()
    else if (!textoBarra.value.trim()) cerrarPanel()
    else campo.value?.blur()
  }
}

// ---------- mandar ----------
const toast = ref<{ texto: string; tipo: TipoToast; n: number } | null>(null)
let nToast = 0
const mostrarToast = (texto: string, tipo: TipoToast) => (toast.value = { texto, tipo, n: ++nToast })

const enviando = ref(false)

function motivoError(motivo: string | undefined): string {
  if (motivo === 'vacio') return t('notch.barra.motivo.vacio')
  if (motivo === 'sin-destino') return t('notch.barra.motivo.sinDestino')
  return motivo ?? ''
}

async function mandar() {
  if (enviando.value || props.sinConexion || !hayTexto.value) return
  const titulo = sesionDestino.value?.titulo ?? ''
  enviando.value = true
  try {
    const r = await mandarBarra()
    if (r.tipo === 'enviado') mostrarToast(t('notch.barra.enviado', { sesion: titulo }), 'exito')
    else if (r.tipo === 'pregunta-pendiente') mostrarToast(t('notch.barra.preguntaPendiente'), 'aviso')
    else mostrarToast(motivoError(r.motivo), 'error')
  } finally {
    enviando.value = false
  }
}

// ---------- menú del chip ----------
const indice = ref(0)
const grupos = computed(() => gruposDestino(sesiones.value))
/** Lo que recorre el teclado: las mismas opciones, en el orden en que se ven agrupadas. */
const opciones = computed(() => grupos.value.flatMap((g) => g.opciones.map((o) => o.sesion)))
const indiceDe = computed(() => new Map(opciones.value.map((s, i) => [s.session_id, i])))
const madreDe = (s: SesionNotch) => tituloDeMadre(s, sesiones.value)

function abrirMenu() {
  if (props.sinConexion) return
  const i = opciones.value.findIndex((s) => s.session_id === destino.value)
  indice.value = Math.max(0, i)
  menuAbierto.value = true
  void nextTick(() => menu.value?.focus())
}

function cerrarMenu() {
  menuAbierto.value = false
}

function alternarMenu() {
  if (menuAbierto.value) cerrarMenu()
  else abrirMenu()
}

function elegir(sid: string) {
  cambiarDestino(sid)
  cerrarMenu()
  void nextTick(() => campo.value?.focus())
}

function onTeclaMenu(e: KeyboardEvent) {
  const n = opciones.value.length
  // En una lista de opciones, Espacio elige como Enter.
  if (e.key === ' ') {
    e.preventDefault()
    const s = opciones.value[indice.value]
    if (s) elegir(s.session_id)
    return
  }
  // Con el foco en el menú, una letra no es para la barra (el panel la mandaría ahí al tipear). Los atajos con
  // Ctrl, Cmd o Alt pasan; AltGr (Ctrl+Alt en Windows) escribe un carácter, así que se frena igual.
  const atajo = (e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState?.('AltGraph')
  if (e.key.length === 1 && !atajo) {
    e.preventDefault()
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    if (n) indice.value = (indice.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const s = opciones.value[indice.value]
    if (s) elegir(s.session_id)
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault()
    cerrarMenu()
    chip.value?.focus()
  }
}

function fueraDelMenu(e: PointerEvent) {
  const donde = e.target as Node | null
  if (!menuAbierto.value || !donde) return
  if (menu.value?.contains(donde) || chip.value?.contains(donde)) return
  cerrarMenu()
}
onMounted(() => document.addEventListener('pointerdown', fueraDelMenu, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', fueraDelMenu, true))

// ---------- movimiento (5.7.7 y 5.7.8) ----------
/** Entradas del menú, el toast y el botón de enviar: fundido con un poco de escala o recorrido; con movimiento reducido, solo fundido. */
function entra(el: Element, done: () => void, desde: { y?: number; scale?: number }, duracion: number) {
  run(() => {
    gsap.killTweensOf(el)
    if (isSoft()) gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: DUR.suave, ease: 'none', overwrite: 'auto', onComplete: done })
    else {
      const hasta = { ...(desde.y === undefined ? {} : { y: 0 }), ...(desde.scale === undefined ? {} : { scale: 1 }) }
      gsap.fromTo(el, { opacity: 0, ...desde }, { opacity: 1, ...hasta, duration: duracion, ease: 'power3.out', overwrite: 'auto', onComplete: done })
    }
  })
}

/** Salidas: fundido corto, sin desplazamiento (con o sin movimiento reducido). */
function sale(el: Element, done: () => void) {
  run(() => {
    gsap.killTweensOf(el)
    gsap.to(el, { opacity: 0, duration: DUR.suave, ease: 'power2.in', overwrite: 'auto', onComplete: done })
  })
}
</script>

<template>
  <div class="barra" data-bloque="barra" :class="{ apagada: sinConexion }">
    <!-- Las regiones de aviso están desde el principio, vacías: un lector de pantalla anuncia lo que entra después. -->
    <div class="anuncio" role="status" aria-atomic="true">
      <Transition :css="false" @enter="(el, done) => entra(el, done, { y: 6 }, DUR.toast)" @leave="sale">
        <NotchToast v-if="toast && toast.tipo !== 'error'" :key="toast.n" :texto="toast.texto" :tipo="toast.tipo" @cerrar="toast = null" />
      </Transition>
    </div>
    <div class="anuncio" role="alert" aria-atomic="true">
      <Transition :css="false" @enter="(el, done) => entra(el, done, { y: 6 }, DUR.toast)" @leave="sale">
        <NotchToast v-if="toast && toast.tipo === 'error'" :key="toast.n" :texto="toast.texto" :tipo="toast.tipo" @cerrar="toast = null" />
      </Transition>
    </div>
    <Transition :css="false" @enter="(el, done) => entra(el, done, { scale: 0.96 }, DUR.menu)" @leave="sale">
      <div
        v-if="menuAbierto"
        ref="menu"
        class="menu"
        role="listbox"
        tabindex="-1"
        :aria-label="t('notch.barra.destinos')"
        :aria-activedescendant="opciones[indice] ? `destino-${opciones[indice].session_id}` : undefined"
        @keydown="onTeclaMenu"
      >
        <div v-for="g in grupos" :key="g.workspace" class="grupo" role="group" :aria-label="g.workspace">
          <span class="grupo-titulo" aria-hidden="true">{{ g.workspace }}</span>
          <button
            v-for="o in g.opciones"
            :id="`destino-${o.sesion.session_id}`"
            :key="o.sesion.session_id"
            type="button"
            role="option"
            class="opcion notch-toque"
            :class="{ activa: indiceDe.get(o.sesion.session_id) === indice }"
            :aria-selected="o.sesion.session_id === destino"
            tabindex="-1"
            @pointerenter="indice = indiceDe.get(o.sesion.session_id) ?? 0"
            @click="elegir(o.sesion.session_id)"
          >
            <NotchHijaMarca v-if="o.nivel > 0 && madreDe(o.sesion)" :madre="madreDe(o.sesion)!" />
            <span class="punto" :class="`e-${o.sesion.estado}`" aria-hidden="true" />
            <span class="opcion-nombre">{{ o.sesion.titulo }}</span>
          </button>
        </div>
      </div>
    </Transition>
    <!-- Destino y texto son un solo campo: el chip es el "para" del mensaje. -->
    <div class="redactar">
      <button
        ref="chip"
        type="button"
        class="chip notch-toque"
        :disabled="sinConexion"
        aria-haspopup="listbox"
        :aria-expanded="menuAbierto"
        :aria-label="nombreChip"
        :title="nombreChip"
        @click="alternarMenu"
      >
        <span class="punto" :class="puntoChip" aria-hidden="true" />
        <span ref="chipTexto" class="chip-texto">{{ chipMostrado }}</span>
        <svg class="chip-flecha" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 4 5 6.5 7.5 4" /></svg>
      </button>
      <div class="campo-caja">
        <textarea
          ref="campo"
          v-model="textoBarra"
          class="campo"
          rows="1"
          enterkeyhint="send"
          :placeholder="placeholder"
          :aria-label="t('notch.barra.campo')"
          :disabled="sinConexion"
          @keydown="onTecla"
        />
        <Transition :css="false" @enter="(el, done) => entra(el, done, { scale: 0.8 }, DUR.menu)" @leave="sale">
          <button
            v-if="hayTexto"
            type="button"
            class="enviar notch-toque"
            :aria-label="t('notch.barra.enviar')"
            :title="t('notch.barra.enviar')"
            :disabled="sinConexion || enviando"
            @click="mandar"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M3.75 7.5 8 3.25l4.25 4.25" /></svg>
          </button>
        </Transition>
      </div>
    </div>
  </div>
</template>

<style scoped>
.barra {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
.anuncio {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.barra.apagada {
  opacity: 0.5;
}
.redactar {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-end;
  background: var(--bg);
  border-radius: var(--r-xl);
  box-shadow: var(--sombra-aro-2);
  transition: box-shadow 150ms ease-out;
}
.redactar:focus-within {
  box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px var(--accent-soft);
}
.chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 150px;
  height: 26px;
  margin: 5px 0 5px 5px;
  padding: 0 7px 0 9px;
  font: inherit;
  font-size: var(--t-xs);
  color: var(--text-2);
  background: var(--surface-2);
  border: 0;
  border-radius: var(--r-xl);
  overflow: hidden;
  transition: background-color 150ms ease-out, color 150ms ease-out;
}
@media (hover: hover) and (pointer: fine) {
  .chip:hover:not(:disabled) {
    color: var(--text);
    background: var(--surface-hover);
  }
}
.chip:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.chip-flecha {
  flex: none;
  width: 10px;
  height: 10px;
  fill: none;
  stroke: var(--text-4);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform 150ms ease-out;
}
.chip[aria-expanded='true'] .chip-flecha {
  transform: rotate(180deg);
}
.chip-texto {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.campo-caja {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
}
.campo {
  flex: 1;
  min-width: 0;
  min-height: 36px;
  max-height: 72px;
  margin: 0;
  padding: 9px 38px 9px 8px;
  font: inherit;
  font-size: var(--t-md);
  line-height: 18px;
  color: var(--text);
  background: transparent;
  border: 0;
  border-radius: var(--r-xl);
  outline: 0;
  resize: none;
  overflow-y: auto;
  scrollbar-width: thin;
}
.campo::placeholder {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--text-4);
}
/* Vacío, el placeholder va en un renglón cortado con "…" (el textarea lo partiría en dos). El "…" lo pone el
   ::placeholder: sin eso el texto corría por debajo del padding del botón de enviar. */
.campo:placeholder-shown {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.campo:disabled {
  cursor: not-allowed;
}
.enviar {
  position: absolute;
  right: 5px;
  bottom: 5px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin: 0;
  padding: 0;
  color: var(--accent-fill-ink);
  background: var(--accent-fill);
  border: 0;
  border-radius: var(--r-circulo);
  box-shadow: var(--sombra-aro-fill);
}
.enviar:disabled {
  opacity: 0.6;
}
.enviar svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.menu {
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  transform-origin: 0% 100%;
  z-index: 4;
  display: grid;
  gap: 1px;
  min-width: 200px;
  max-width: 100%;
  max-height: 220px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px;
  background: var(--surface-2);
  border-radius: var(--r-lg);
  box-shadow: 0 6px 20px -8px rgba(0, 0, 0, 0.5), inset 0 0 0 1px var(--line-2);
  outline: 0;
}
.grupo {
  display: grid;
  gap: 1px;
}
.grupo + .grupo {
  margin-top: 4px;
}
/* Encabezado del workspace: chico y gris, sin foco ni elección. */
.grupo-titulo {
  padding: 4px 10px 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-xs);
  color: var(--text-3);
}
.opcion {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 7px 10px;
  font: inherit;
  font-size: 0.78rem;
  text-align: left;
  color: var(--text);
  background: none;
  border: 0;
  border-radius: var(--r-sm);
}
.opcion.activa {
  background: var(--surface-hover);
}
.opcion[aria-selected='true'] .opcion-nombre {
  font-weight: 600;
}
.opcion-nombre {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.punto {
  flex: none;
  width: 7px;
  height: 8px;
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
  background: var(--st-idle);
}
.punto.e-te-toca {
  background: var(--miel);
}
.punto.e-trabajando {
  background: var(--st-working);
}
.punto.e-termino {
  background: var(--st-done);
}
</style>
