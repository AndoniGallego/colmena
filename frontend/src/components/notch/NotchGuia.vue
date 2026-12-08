<script setup lang="ts">
import { t } from '../../i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { guia, mirando, pedir, preguntaGuia, puedeSiguiente, seguirViva, siguiente, terminar, textoCajita } from '../../state/guia'

/** `saliendo`: la guía se cerró y la cajita sigue montada solo para animar su salida. */
withDefaults(defineProps<{ saliendo?: boolean }>(), { saliendo: false })
const emit = defineEmits<{ cerrar: [] }>()

const MAX_PREGUNTA = 300

const pregunta = ref('')
const campo = ref<HTMLInputElement | null>(null)

/** La guía espera el próximo paso (después de pedir o de "Hecho, siguiente"): el punto late en miel. */
const bloqueado = computed(() => mirando.value || guia.value.estado === 'reunion')
const hayError = computed(() => guia.value.estado === 'error' || guia.value.estado === 'reunion')
const conPaso = computed(() => (guia.value.estado === 'paso' || guia.value.estado === 'fin') && guia.value.total > 0)
const texto = computed(() => textoCajita(guia.value))
const etiquetaMirando = texto
const hayCuerpo = computed(() => !mirando.value && texto.value !== '')
const verSiguiente = computed(() => puedeSiguiente(guia.value))
const verListo = computed(() => guia.value.estado === 'fin')
const enGuia = computed(() => seguirViva(guia.value))
const verSalir = computed(() => enGuia.value && guia.value.estado !== 'fin')
const invitacion = computed(() => (enGuia.value ? t('notch.guia.otraCosa') : t('notch.guia.queQueres')))

function enviar() {
  const limpia = pregunta.value.trim()
  if (!limpia || bloqueado.value) return
  pregunta.value = ''
  void pedir(limpia)
}

function onKey(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Enter') {
    e.preventDefault()
    enviar()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    emit('cerrar')
  }
}

const enfocarCampo = () => campo.value?.focus({ preventScroll: true })

// En Windows la ventana del notch recibe el foco después de montar la cajita (Ctrl+Alt+V): el cursor vuelve al campo.
onMounted(() => {
  enfocarCampo()
  window.addEventListener('focus', enfocarCampo)
})
onBeforeUnmount(() => window.removeEventListener('focus', enfocarCampo))
// Al tocar "Hecho, siguiente" el botón se va y el campo queda deshabilitado: el foco vuelve cuando llega el paso.
watch(mirando, (ahora) => {
  if (!ahora) enfocarCampo()
}, { flush: 'post' })
</script>

<template>
  <section class="guia" :class="{ saliendo }" :inert="saliendo || undefined" :aria-label="t('notch.guia.titulo')">
    <div class="campo" :class="{ mirando }">
      <header class="cabeza">
        <span class="punto" :class="{ late: mirando, error: hayError }" aria-hidden="true" />
        <span v-if="mirando" class="titulo" aria-hidden="true">{{ etiquetaMirando }}</span>
        <span v-else class="titulo tipo" aria-hidden="true"
          >{{ t('notch.guia.titulo') }}<template v-if="conPaso"> · {{ t('notch.guia.paso') }} <span class="num">{{ guia.paso }}/{{ guia.total }}</span></template></span
        >
        <span v-if="!verSalir" class="hint esc" aria-hidden="true">{{ t('notch.guia.esc') }}</span>
        <button v-else type="button" class="ico salir" :aria-label="t('notch.guia.salir')" :title="t('notch.guia.salirTitulo')" @click="terminar()">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
          </svg>
        </button>
      </header>
      <p v-if="preguntaGuia" class="pregunta"><span class="vh">{{ t('notch.guia.preguntaste') }}</span>{{ preguntaGuia }}</p>
      <p class="estado" :class="{ error: hayError, vacio: !hayCuerpo }" role="status">
        <span v-if="mirando" class="vh">{{ etiquetaMirando }}</span>
        <template v-else-if="conPaso"
          ><span class="vh">{{ t('notch.guia.pasoDe', { paso: guia.paso, total: guia.total }) }}</span><span class="cuerpo">{{ guia.texto }}</span></template
        >
        <template v-else>{{ texto }}</template>
      </p>
      <div class="fila">
        <button v-if="verSiguiente" type="button" class="ghost sig" @click="siguiente()">
          {{ t('notch.guia.hechoSiguiente') }}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.5 8h8.5M8.75 4.5 12.25 8l-3.5 3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button v-if="verListo" type="button" class="ghost listo" @click="terminar()">
          {{ t('notch.guia.listo') }}
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.75 8.25 6.75 11.25 12.25 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <input
          ref="campo"
          v-model="pregunta"
          type="text"
          :maxlength="MAX_PREGUNTA"
          :disabled="bloqueado"
          :aria-label="invitacion"
          :placeholder="invitacion"
          enterkeyhint="send"
          autocomplete="off"
          spellcheck="false"
          @keydown="onKey"
        />
        <span class="hint" aria-hidden="true">↵</span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.guia {
  display: grid;
}
/* Una sola superficie (la del notch): barra arriba con hairline, sin cajas internas. */
.campo {
  --entra: cubic-bezier(0.2, 0, 0, 1);
  --sale: cubic-bezier(0.4, 0, 1, 1);
  position: relative;
  display: grid;
  margin: 0 0 4px;
  transform-origin: 50% 0%;
  animation: campo-entra 220ms var(--entra) both;
}
.saliendo .campo {
  animation: campo-sale 180ms var(--sale) forwards;
}
@keyframes campo-entra {
  from {
    opacity: 0;
    transform: translateY(-6px) scale(0.97);
  }
}
@keyframes campo-sale {
  to {
    opacity: 0;
    transform: translateY(-4px) scale(0.97);
  }
}
@keyframes campo-funde {
  from {
    opacity: 0;
  }
}
@keyframes campo-funde-sale {
  to {
    opacity: 0;
  }
}
:root[data-motion='soft'] .campo {
  animation: campo-funde 150ms ease-out both;
}
:root[data-motion='soft'] .saliendo .campo {
  animation: campo-funde-sale 150ms ease-out forwards;
}

/* ---- Barra: punto de estado, GUÍA · PASO n/total y la ✕ ---- */
.cabeza {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 2px 0 4px;
  border-bottom: 1px solid var(--line);
}
.punto {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: var(--r-circulo);
  background: var(--st-working);
}
.punto.late {
  background: var(--miel);
  box-shadow: var(--sombra-foco-miel);
  animation: latido 1.8s ease-in-out infinite;
}
.punto.error {
  background: var(--danger);
}
@keyframes latido {
  50% {
    opacity: 0.45;
  }
}
.titulo {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 600 var(--t-sm) var(--font-ui);
  letter-spacing: -0.005em;
  color: var(--text);
}
.titulo.tipo {
  font: 500 var(--t-xs) var(--font-mono);
  letter-spacing: 0.01em;
  color: var(--text-3);
}
.num {
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
}
.hint {
  flex: none;
  font: 500 var(--t-xs) var(--font-mono);
  color: var(--text-4);
}
.esc {
  margin-left: auto;
  padding-right: 6px;
  letter-spacing: 0.06em;
}

/* ---- Pregunta y paso ---- */
.pregunta {
  margin: 8px 4px 0;
  font: 500 var(--t-xs) / 1.35 var(--font-ui);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.vh {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
/* El paso con una rayita de 2 px a la izquierda, como las notas de la reunión. */
.estado {
  position: relative;
  margin: 8px 0 0;
  padding: 1px 4px 1px 14px;
  font: 500 var(--t-md) / 1.45 var(--font-ui);
  color: var(--text);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}
.estado::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 3px;
  bottom: 3px;
  width: 2px;
  border-radius: var(--r-pill);
  background: var(--st-working);
  opacity: 0.85;
}
.estado.error {
  color: var(--danger);
}
.estado.error::before {
  background: var(--danger);
}
.estado.vacio {
  margin: 0;
  padding: 0;
}
.estado.vacio::before {
  content: none;
}

/* ---- Fila: acción ghost, campo y el ↵ ---- */
.fila {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}
input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 2px 4px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  caret-color: var(--text);
  font: 16px/1.4 var(--font-ui);
}
.ghost + input {
  padding-left: 10px;
}
input::placeholder {
  color: var(--text-4);
}
input:disabled {
  color: var(--text-3);
}
input:disabled + .hint {
  opacity: 0.4;
}
.fila .hint {
  padding: 0 6px 0 2px;
  font-size: var(--t-sm);
}

/* ---- Botones: transparentes, sin relleno; el lima solo en el foco de teclado ---- */
button {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-2);
  font: 600 var(--t-sm) var(--font-ui);
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color 150ms ease-out,
    color 150ms ease-out,
    scale 150ms ease-out;
}
/* Zona táctil de 44 px sin mover el layout. */
button::before {
  content: '';
  position: absolute;
  inset: -6px -2px;
}
/* El margen negativo alinea el texto del botón con el resto; el fondo del hover sobresale. */
.ghost {
  height: 32px;
  margin-left: -6px;
  padding: 0 8px 0 10px;
  white-space: nowrap;
}
.ico {
  width: 32px;
  height: 32px;
  margin-left: auto;
}
.ico::before {
  inset: -6px;
}
.salir {
  color: var(--text-3);
}
button:active {
  scale: var(--press-scale);
}
button:focus:not(:focus-visible) {
  outline: none;
}
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
@media (hover: hover) and (pointer: fine) {
  button:hover {
    background: color-mix(in oklab, var(--text) 9%, transparent);
    color: var(--text);
    scale: 1.04;
  }
  button:hover:active {
    scale: var(--press-scale);
  }
  .salir:hover {
    color: var(--danger);
    background: var(--danger-soft);
  }
}
@media (prefers-reduced-motion: reduce) {
  .campo {
    animation: campo-funde 150ms ease-out both;
  }
  .saliendo .campo {
    animation: none;
    opacity: 0;
  }
  .punto.late {
    animation: none;
  }
  button {
    transition: none;
  }
}
</style>
