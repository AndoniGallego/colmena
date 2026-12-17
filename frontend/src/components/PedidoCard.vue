<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PedidoPermiso } from '../api/types'
import { detalleEntrada, permisoRiesgoso } from '../lib/pedidoCard'
import { t } from '../i18n'
import { TECLAS_ACEPTAR, atajoPedido, hayAtajosPedido } from '../lib/atajosPedido'
import { etiquetaCombo } from '../lib/teclas'
import Icon from './Icon.vue'

const props = defineProps<{ pedido: PedidoPermiso; busy?: boolean; done?: boolean; changed?: boolean }>()
const emit = defineEmits<{ permitir: [id: string]; rechazar: [id: string, motivo: string]; siempre: [id: string] }>()

const motivo = ref('')
const mostrarRegla = ref(false)
const abierto = computed(() => props.pedido.estado === 'abierto')
const detalle = computed(() => detalleEntrada(props.pedido))
const ESTADOS_AVISO = ['enviando', 'permitido', 'rechazado', 'siempre', 'terminal', 'vencido', 'dialogo']
const aviso = computed(() => (ESTADOS_AVISO.includes(props.pedido.estado) ? t(`tarjetas.pedido.estado.${props.pedido.estado}`) : ''))
const puede = computed(() => abierto.value && !props.busy && !props.done && !props.changed)

/** El botón que se tocó: el spinner va adentro de ese. */
const tocado = ref<'si' | 'no' | null>(null)
const girando = (b: 'si' | 'no') => !!props.busy && tocado.value === b

function onPermitir() {
  if (!puede.value) return
  tocado.value = 'si'
  emit('permitir', props.pedido.id)
}

function onRechazar() {
  if (!puede.value) return
  tocado.value = 'no'
  emit('rechazar', props.pedido.id, motivo.value)
}

// Atajos solo en PC y con el foco en la tarjeta; escribiendo el motivo, las teclas son del textarea.
const atajosPc = hayAtajosPedido()
const atajos = computed(() => atajosPc && !permisoRiesgoso(props.pedido))
const kbdAceptar = etiquetaCombo('mod+enter')
function onTecla(e: KeyboardEvent) {
  if (!atajos.value || !puede.value || mostrarRegla.value) return
  if (atajoPedido(e, { aceptarConAtajo: true }) !== 'aceptar') return
  e.preventDefault()
  e.stopPropagation()
  onPermitir()
}

function onSiempre() {
  if (!puede.value || !props.pedido.regla) return
  if (!mostrarRegla.value) {
    mostrarRegla.value = true
    return
  }
  emit('siempre', props.pedido.id)
}
</script>

<template>
  <div class="pc stagger" tabindex="-1" @keydown="onTecla">
    <div class="top">
      <span class="kicker">{{ t('tarjetas.pedido.permiso') }}</span>
      <span class="tool mono">{{ pedido.herramienta }}</span>
      <span v-if="done" class="stamp"><Icon name="check" :size="12" /> {{ t('tarjetas.pedido.respondido') }}</span>
    </div>
    <h2 class="title">{{ t('tarjetas.pedido.quiereUsar', { herramienta: pedido.herramienta }) }}</h2>
    <pre v-if="detalle" class="code mono">{{ detalle }}</pre>
    <p v-if="pedido.piso" class="piso" role="note"><Icon name="lock" :size="13" />{{ t('tarjetas.pedido.piso', { motivo: pedido.piso }) }}</p>

    <p v-if="aviso" class="info">{{ aviso }}</p>

    <template v-else-if="abierto">
      <div v-if="mostrarRegla && pedido.regla" class="regla">
        <p class="regla-t">{{ t('tarjetas.pedido.regla') }}</p>
        <p class="mono regla-c">{{ pedido.regla.contenido }}</p>
        <p class="mono regla-a">{{ pedido.regla.archivo }}</p>
        <button type="button" class="btn always" :disabled="!puede" @click="onSiempre">{{ t('tarjetas.pedido.confirmarPin') }}</button>
      </div>
      <template v-else>
        <label class="motivo">
          <span class="motivo-l">{{ t('tarjetas.pedido.motivo') }}</span>
          <textarea v-model="motivo" rows="2" :placeholder="t('tarjetas.pedido.porQueNo')" :disabled="!puede" />
        </label>
        <div class="actions">
          <button type="button" class="btn primary" data-aceptar :disabled="!puede" :aria-busy="girando('si') || undefined" :aria-keyshortcuts="atajos ? TECLAS_ACEPTAR : undefined" @click="onPermitir">
            <span v-if="girando('si')" class="spin" aria-hidden="true" />{{ t('tarjetas.pedido.permitir') }}<kbd v-if="atajos" class="kbd" aria-hidden="true">{{ kbdAceptar }}</kbd>
          </button>
          <button type="button" class="btn ghost" :disabled="!puede" :aria-busy="girando('no') || undefined" @click="onRechazar">
            <span v-if="girando('no')" class="spin" aria-hidden="true" />{{ t('tarjetas.pedido.rechazar') }}
          </button>
          <button v-if="pedido.regla && !pedido.piso" type="button" class="btn always" :disabled="!puede" @click="onSiempre">{{ t('tarjetas.pedido.permitirSiempre') }}</button>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.pc {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.pc:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: var(--r-sm);
}
.btn .spin {
  flex: none;
  width: 13px;
  height: 13px;
}
/* Pistas de teclado: solo con mouse y teclado; en el celu no existen. */
.kbd {
  display: none;
}
@media (hover: hover) and (pointer: fine) {
  .pc:focus-within .kbd {
    display: inline-block;
  }
  .kbd {
    padding: 0 5px;
    border-radius: var(--r-xs);
    font-family: var(--font-ui);
    font-size: var(--t-xs);
    font-weight: 500;
    line-height: 1.5;
    opacity: 0.72;
    box-shadow: inset 0 0 0 1px currentColor;
  }
}
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.kicker {
  font-size: var(--t-xs);
  letter-spacing: 0.01em;
  font-weight: 600;
  color: var(--st-blocked);
}
.tool {
  font-size: var(--t-xs);
  padding: 2px 7px;
  border-radius: var(--r-xs);
  color: var(--text-3);
  background: var(--bg-2);
  border: 1px solid var(--line);
}
.stamp {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--t-xs);
  letter-spacing: 0.01em;
  color: var(--st-done);
  padding: 3px 8px;
  border-radius: var(--r-xs);
  border: 1px solid color-mix(in srgb, var(--st-done) 45%, transparent);
}
.title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.code {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  line-height: 1.55;
  color: var(--text);
  background: var(--bg-2);
  border: 1px solid var(--line);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 16em;
  overflow: auto;
  overscroll-behavior: contain;
  min-width: 0;
}
.info {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.45;
  color: var(--text-2);
}
.motivo {
  display: grid;
  gap: 6px;
}
.motivo-l {
  font-size: var(--t-sm);
  color: var(--text-3);
}
.motivo textarea {
  width: 100%;
  resize: none;
  padding: 10px 12px;
  border-radius: var(--r-12);
  font: inherit;
  font-size: 16px;
  line-height: 1.45;
  color: var(--text);
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  outline: none;
}
.piso {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  font-size: var(--t-md);
  color: var(--text-2);
}
.piso :deep(svg) { flex: none; margin-top: 3px; color: var(--accent); }
.regla {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  background: var(--bg-2);
  border: 1px solid var(--line);
}
.regla-t {
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text-2);
}
.regla-c,
.regla-a {
  margin: 0;
  font-size: var(--t-md);
  overflow-wrap: anywhere;
  color: var(--text);
}
.regla-a {
  color: var(--text-3);
}
.actions {
  display: grid;
  gap: 8px;
}
.btn {
  gap: 8px;
  height: 46px;
  padding: 0 16px;
  border-radius: var(--r-12);
  font-size: var(--t-base);
  font-weight: 620;
}
.btn:disabled {
  opacity: 0.5;
}
.primary {
  background: var(--accent-fill);
  color: var(--accent-fill-ink);
  box-shadow: var(--sombra-aro-fill);
}
.ghost {
  color: var(--text-2);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
}
.always {
  height: 40px;
  font-size: var(--t-lg);
  color: var(--st-blocked);
  background: transparent;
  box-shadow: var(--sombra-aro-bloqueado);
}
@media (min-width: 640px) {
  .actions {
    grid-auto-flow: column;
    grid-auto-columns: max-content;
    align-items: center;
  }
  .btn {
    height: 40px;
  }
}
</style>
