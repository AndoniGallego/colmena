<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { EstadoIndice, ResultadoCommit } from '../api/indiceApi'
import { MAX_TITULO, largoTitulo, problemaMensaje, resumenPreparado } from '../lib/commitMensaje'
import { cargarMensaje, commitearIndice, indice, pedirMensajeSesion } from '../state/indice'
import DiffComentarioSheet from './DiffComentarioSheet.vue'
import InlineAlert from './InlineAlert.vue'

const props = defineProps<{ open: boolean; estado: EstadoIndice }>()
const emit = defineEmits<{ close: []; hecho: [r: ResultadoCommit] }>()

const texto = ref('')
const tocado = ref(false)
const ta = ref<HTMLTextAreaElement | null>(null)
const boton = ref<HTMLButtonElement | null>(null)
/** El borrador del servidor ya llegó: antes, el texto puede ser de otra vuelta. */
const listo = ref(false)

watch(
  () => props.open,
  async (o) => {
    if (!o) return
    tocado.value = false
    listo.value = false
    texto.value = indice.mensaje.borrador || indice.mensaje.propuesta
    await cargarMensaje()
    if (!tocado.value) texto.value = indice.mensaje.borrador || indice.mensaje.propuesta
    listo.value = true
  },
  { immediate: true },
)

const largo = computed(() => largoTitulo(texto.value))
const problema = computed(() => problemaMensaje(texto.value))
const propuesta = computed(() => indice.mensaje.propuesta)
const propuestaNueva = computed(() => !!propuesta.value && propuesta.value !== texto.value)
const bloqueo = computed(() => props.estado.bloqueo)
const puede = computed(() => listo.value && !problema.value && !bloqueo.value && !indice.ocupado && props.estado.staged.length > 0)
const textoBoton = computed(() => (props.estado.protegida ? `Commitear en ${props.estado.rama}` : 'Commitear'))

function escribir(e: Event) {
  tocado.value = true
  texto.value = (e.target as HTMLTextAreaElement).value
}

function usarPropuesta() {
  texto.value = propuesta.value
  tocado.value = true
  ta.value?.focus()
}

async function commitear() {
  if (!puede.value) return
  const r = await commitearIndice(texto.value, props.estado.protegida ? props.estado.rama : undefined)
  if (r) emit('hecho', r)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    // En una rama protegida el atajo no confirma: lleva al botón, que nombra la rama.
    if (props.estado.protegida) boton.value?.focus()
    else commitear()
  }
}
</script>

<template>
  <DiffComentarioSheet :open="open" titulo="Commitear" test-id="commit-sheet" @close="emit('close')">
    <p class="sub">
      {{ resumenPreparado(estado.staged.length) }} en <bdi class="mono">{{ estado.rama }}</bdi>
    </p>
    <InlineAlert v-if="estado.protegida" tone="warn">
      <bdi class="mono">{{ estado.rama }}</bdi> es una rama protegida: el commit va directo ahí.
    </InlineAlert>
    <InlineAlert v-if="bloqueo">{{ bloqueo }}</InlineAlert>

    <label class="lab" for="commit-msg">
      <span>Mensaje</span>
      <span class="cont mono" :class="{ pasado: largo > MAX_TITULO }" data-test="contador">{{ largo }}/{{ MAX_TITULO }}</span>
    </label>
    <textarea
      id="commit-msg"
      ref="ta"
      class="msg mono"
      data-test="mensaje-commit"
      rows="6"
      spellcheck="false"
      autocapitalize="off"
      :value="texto"
      :aria-invalid="problema ? 'true' : undefined"
      aria-describedby="commit-nota"
      @input="escribir"
      @keydown="onKey"
    />
    <p v-if="problema && texto" class="prob" role="status">{{ problema }}</p>

    <div v-if="propuestaNueva" class="prop" data-test="propuesta">
      <p class="prop-t">La sesión propone</p>
      <pre class="prop-m mono">{{ propuesta }}</pre>
      <button type="button" class="btn btn-ghost hit" data-test="usar-propuesta" @click="usarPropuesta">Usar esta</button>
    </div>

    <div class="pedir">
      <button
        type="button"
        class="btn btn-ghost hit"
        data-test="pedir-mensaje"
        :disabled="indice.mensaje.pedido"
        @click="pedirMensajeSesion"
      >Pedírselo a la sesión</button>
      <template v-if="indice.mensaje.pedido">
        <span class="nota" role="status">Pedido: cuando conteste, aparece acá</span>
        <button type="button" class="btn btn-ghost hit" data-test="ver-propuesta" @click="cargarMensaje">Ver si llegó</button>
      </template>
    </div>

    <p id="commit-nota" class="nota">
      Se commitea sin pre-commit ni firma<template v-if="estado.tiene_precommit">: este repo tiene ganchos, corrélos vos si hacen falta</template>. No se hace push.
    </p>
    <InlineAlert v-if="indice.error && open">{{ indice.error }}</InlineAlert>

    <div class="sheet-actions">
      <button type="button" class="btn btn-ghost" @click="emit('close')">Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        ref="boton"
        data-test="commitear"
        :disabled="!puede"
        :aria-busy="indice.ocupado"
        @click="commitear"
      >{{ textoBoton }}</button>
    </div>
  </DiffComentarioSheet>
</template>

<style scoped>
.sub { margin: 0 0 10px; font-size: var(--t-md); color: var(--text-2); }
.lab { display: flex; justify-content: space-between; align-items: baseline; margin: 10px 0 6px; font-size: 13px; font-weight: 600; color: var(--text-2); }
.cont { font-size: 12px; font-weight: 500; color: var(--text-4); font-variant-numeric: tabular-nums; }
.cont.pasado { color: var(--danger); }
.msg { width: 100%; box-sizing: border-box; min-height: 132px; max-height: 40dvh; padding: 10px 12px; border-radius: var(--r-md); background: var(--surface); color: var(--text); font-size: 16px; line-height: 1.45; resize: vertical; box-shadow: var(--sombra-aro-2); border: 0; }
.msg:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.prob { margin: 6px 0 0; font-size: 13px; color: var(--danger); }
.prop { margin-top: 10px; padding: 10px 12px; border-radius: var(--r-md); background: var(--miel-soft); }
.prop-t { margin: 0 0 4px; font-size: 12px; font-weight: 600; color: var(--text-2); }
.prop-m { margin: 0 0 8px; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); max-height: 22dvh; overflow-y: auto; overscroll-behavior: contain; }
.pedir { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.nota { margin: 10px 0; font-size: 12px; color: var(--text-3); }
.pedir .nota { margin: 0; }
.btn { touch-action: manipulation; }
</style>
