<script setup lang="ts">
import { t } from '../../i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { EstadoReunionFront } from '../../state/reunion'
import { ALTO_BARRA, CONFIRMAR_MS, pasoTerminar, transcurrido } from '../../lib/reunionBarra'

/** Barra única de la ventana "Reunión": estado, tiempo y cuatro botones de ícono. Es la zona de arrastre. */
const props = defineProps<{
  estado: EstadoReunionFront['estado']
  etiqueta: string
  /** Clase del puntito: el estado o `sin_subtitulos`. */
  claseEstado: string
  inicio: number | null
  enCurso: boolean
  puedeTerminar: boolean
  llena: boolean
  /** Ventana sin marco de la app: se puede guardar en el notch. */
  guardable: boolean
  /** La app tiene el comando para achicar la ventana. */
  achicable: boolean
  achicada: boolean
}>()
const emit = defineEmits<{ pausar: []; seguir: []; terminar: []; achicar: []; 'al-notch': [] }>()

const ahora = ref(Date.now())
let reloj: ReturnType<typeof setInterval> | null = null
const tiempo = computed(() => transcurrido(props.inicio, ahora.value))

function pararReloj() {
  if (reloj !== null) clearInterval(reloj)
  reloj = null
}
watch(
  () => props.enCurso && props.inicio !== null,
  (corre) => {
    pararReloj()
    ahora.value = Date.now()
    if (corre) reloj = setInterval(() => (ahora.value = Date.now()), 1000)
  },
  { immediate: true },
)

const confirmando = ref(false)
let vence: ReturnType<typeof setTimeout> | null = null
function desarmar() {
  if (vence !== null) clearTimeout(vence)
  vence = null
  confirmando.value = false
}
function tocarTerminar() {
  const paso = pasoTerminar(confirmando.value, props.llena)
  desarmar()
  if (paso.terminar) {
    emit('terminar')
    return
  }
  confirmando.value = true
  vence = setTimeout(desarmar, CONFIRMAR_MS)
}
watch(() => props.puedeTerminar, (puede) => !puede && desarmar())

onBeforeUnmount(() => {
  pararReloj()
  desarmar()
})

/** "Escuchando" lo dice el puntito; los otros estados se leen al lado del título. */
const etiquetaVisible = computed(() => props.claseEstado !== 'escuchando')
</script>

<template>
  <header class="barra" :style="{ '--alto-barra': `${ALTO_BARRA}px` }">
    <span class="punto loop" :class="`e-${claseEstado}`" aria-hidden="true" />
    <h3>{{ t('notch.reunion.titulo') }}</h3>
    <span v-if="tiempo" class="tiempo" :title="t('notch.reunion.barra.duracion')">{{ tiempo }}</span>
    <span v-if="etiqueta" class="etiqueta" :class="{ 'solo-lector': !etiquetaVisible }" role="status">{{ etiqueta }}</span>
    <div v-if="enCurso" class="botones" role="group" :aria-label="t('notch.reunion.barra.controles')">
      <button
        v-if="estado === 'pausada'"
        type="button"
        class="ico"
        :aria-label="t('notch.reunion.barra.seguir')"
        :title="t('notch.reunion.barra.seguir')"
        @click="emit('seguir')"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5.25 3.6v8.8a.5.5 0 0 0 .77.42l6.6-4.4a.5.5 0 0 0 0-.84l-6.6-4.4a.5.5 0 0 0-.77.42Z" fill="currentColor" />
        </svg>
      </button>
      <button
        v-else
        type="button"
        class="ico"
        :aria-label="t('notch.reunion.barra.pausar')"
        :title="t('notch.reunion.barra.pausar')"
        :disabled="estado !== 'escuchando'"
        @click="emit('pausar')"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5.75 3.75v8.5M10.25 3.75v8.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
      <button
        type="button"
        class="ico terminar"
        :class="{ confirmando, principal: llena }"
        :aria-label="confirmando ? t('notch.reunion.barra.confirmarTerminar') : t('notch.reunion.barra.terminar')"
        :title="confirmando ? t('notch.reunion.barra.tocaDeNuevo') : t('notch.reunion.barra.terminar')"
        :disabled="!puedeTerminar"
        @click="tocarTerminar"
        @keydown.esc="desarmar"
        @blur="desarmar"
      >
        <span v-if="confirmando" class="confirmar">{{ t('notch.reunion.barra.preguntaTerminar') }}</span>
        <svg v-else width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1.75" stroke="currentColor" stroke-width="1.6" />
        </svg>
      </button>
      <button
        v-if="achicable"
        type="button"
        class="ico"
        :aria-label="achicada ? t('notch.reunion.barra.agrandar') : t('notch.reunion.barra.achicar')"
        :title="achicada ? t('notch.reunion.barra.agrandar') : t('notch.reunion.barra.achicar')"
        :aria-expanded="!achicada"
        @click="emit('achicar')"
      >
        <svg v-if="achicada" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5 6 8 3l3 3M5 10l3 3 3-3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <svg v-else width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M5 3.25 8 6.25l3-3M5 12.75l3-3 3 3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button v-if="guardable" type="button" class="ico" :aria-label="t('notch.reunion.barra.guardarEnNotch')" :title="t('notch.reunion.barra.guardarEnNotch')" @click="emit('al-notch')">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="3" y="1.75" width="10" height="4" rx="2" stroke="currentColor" stroke-width="1.5" />
          <path d="M8 14.25V8.5M5.6 10.6 8 8.2l2.4 2.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.barra {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--alto-barra);
  padding: 0 8px 0 14px;
  box-sizing: border-box;
  border-bottom: 1px solid var(--line);
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}
.punto {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: var(--r-circulo);
  background: var(--st-idle);
}
.punto.e-escuchando {
  background: var(--miel);
  box-shadow: var(--sombra-foco-miel);
  animation: latido 1.8s ease-in-out infinite;
}
.punto.e-sin_subtitulos,
.punto.e-sin_pc,
.punto.e-llena {
  background: var(--st-blocked);
}
.punto.e-guardada {
  background: var(--st-done);
}
.punto.e-terminando {
  background: var(--st-working);
}
@keyframes latido {
  50% {
    opacity: 0.45;
  }
}
h3 {
  margin: 0;
  font: 600 var(--t-sm) var(--font-ui);
  letter-spacing: -0.005em;
  color: var(--text);
}
.tiempo {
  font: 500 var(--t-xs) var(--font-mono);
  font-variant-numeric: tabular-nums;
  color: var(--text-3);
}
.etiqueta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-xs);
  color: var(--text-3);
}
.solo-lector {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.botones {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}
.ico {
  position: relative;
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color 150ms ease-out,
    color 150ms ease-out,
    scale 150ms ease-out;
}
/* Zona táctil de 36 px sin mover la barra. */
.ico::before {
  content: '';
  position: absolute;
  inset: -4px -2px;
}
.ico:focus:not(:focus-visible) {
  outline: none;
}
.ico:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
.ico:active:not(:disabled) {
  scale: var(--press-scale);
}
.ico:disabled {
  opacity: 0.4;
  cursor: default;
}
.terminar.confirmando,
.terminar.principal {
  color: var(--danger);
  background: var(--danger-soft);
}
.confirmar {
  font-size: var(--t-xs);
  font-weight: 600;
  white-space: nowrap;
}
@media (hover: hover) and (pointer: fine) {
  .ico:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text) 9%, transparent);
    color: var(--text);
    scale: 1.04;
  }
  .ico:hover:active:not(:disabled) {
    scale: var(--press-scale);
  }
  .terminar:hover:not(:disabled) {
    background: var(--danger-soft);
    color: var(--danger);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ico {
    transition: none;
  }
  .punto.e-escuchando {
    animation: none;
  }
}
</style>
