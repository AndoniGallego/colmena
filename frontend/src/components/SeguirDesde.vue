<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '../api/types'
import { postBifurcar } from '../state/app'
import SeguirDesdeSheet from './SeguirDesdeSheet.vue'

const props = defineProps<{ sessionId?: string }>()
const emit = defineEmits<{ sinFoco: [] }>()

const abierta = ref(false)
const abriendo = ref(false)
const aviso = ref('')
const error = ref('')
let uuid = ''
let op = ''
let opener: HTMLElement | null = null
let timer: ReturnType<typeof setTimeout> | undefined

function limpiarLuego() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    aviso.value = ''
    error.value = ''
  }, 6000)
}

function mensajeDeError(e: unknown): string {
  const status = e instanceof ApiError ? e.status : 0
  if (status === 429) return 'Llegaste al tope de pestañas nuevas por ahora. Probá en un rato.'
  if (status === 404) return 'Esa sesión o ese mensaje ya no están.'
  if (status === 422) return 'Desde ese mensaje no se puede seguir. Probá con otro.'
  return 'No pude abrir la copia. Probá de nuevo.'
}

function pedir(desde: string, boton: HTMLElement | null = null) {
  if (abriendo.value) return
  uuid = desde
  opener = boton
  op = `bf${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 32)
  error.value = ''
  abierta.value = true
}

// El foco vuelve al botón que abrió la hoja; si ya no se puede enfocar, la lista lo lleva al área de escribir.
// Va después del tick para ganarle a la restauración del focus trap, que usa document.activeElement.
watch(abierta, (on) => {
  if (on) return
  const boton = opener
  opener = null
  void nextTick(() => {
    const enfocable = boton && boton.isConnected && !(boton as HTMLButtonElement).disabled
    if (enfocable) boton.focus()
    else emit('sinFoco')
  })
}, { flush: 'post' })

watch(() => props.sessionId, () => {
  uuid = ''
  abierta.value = false
})

async function confirmar() {
  const sid = props.sessionId
  if (!sid || !uuid || abriendo.value) return
  abriendo.value = true
  aviso.value = ''
  error.value = ''
  try {
    await postBifurcar(sid, { uuid, id: op })
    aviso.value = 'Abrí la copia en una pestaña nueva.'
  } catch (e) {
    error.value = mensajeDeError(e)
  } finally {
    abriendo.value = false
    abierta.value = false
    limpiarLuego()
  }
}

onBeforeUnmount(() => clearTimeout(timer))

defineExpose({ pedir, confirmar, abriendo })
</script>

<template>
  <div class="seguir-avisos">
    <p class="seguir-aviso" role="status" aria-live="polite">{{ aviso }}</p>
    <p v-if="error" class="seguir-aviso err" role="alert">{{ error }}</p>
  </div>
  <SeguirDesdeSheet :open="abierta" :busy="abriendo" @confirm="confirmar" @cancel="abierta = false" />
</template>

<style scoped>
.seguir-avisos {
  position: fixed;
  left: 50%;
  bottom: calc(96px + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-vista);
  transform: translateX(-50%);
  display: grid;
  gap: 6px;
  width: max-content;
  max-width: calc(100vw - 32px);
  pointer-events: none;
}
.seguir-aviso {
  margin: 0;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-pop);
  font-size: var(--t-xs);
  color: var(--text-2, var(--text-3));
}
.seguir-aviso:empty {
  display: none;
}
.seguir-aviso.err {
  color: var(--danger, #e66);
}
</style>
