<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Agent } from '../api/types'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { NIVELES, ayudaNivel, etiquetaModo, etiquetaNivel, motivoNoCambiar, nivelDe, type Nivel } from '../lib/modoPermisos'
import { desktop } from '../lib/viewport'
import { abrirAutonomia, autonomiaSheet } from '../state/autonomia'
import AutonomiaConfirmSheet from './AutonomiaConfirmSheet.vue'
import AutonomiaPinSheet from './AutonomiaPinSheet.vue'
import Icon from './Icon.vue'
import SegControl from './SegControl.vue'

const props = defineProps<{ agent: Agent }>()

const actual = computed(() => nivelDe(props.agent.modo))
const motivo = computed(() => motivoNoCambiar(props.agent))
const opciones = NIVELES.map((n) => ({ value: n, label: etiquetaNivel(n) }))
const ayuda = computed(() => {
  if (motivo.value) return motivo.value
  if (actual.value) return ayudaNivel(actual.value)
  const modo = etiquetaModo(props.agent.modo)
  return modo ? t('tablero.agente.modoPermisos', { modo }) : ''
})

function elegir(nivel: Nivel) {
  if (motivo.value || nivel === actual.value || !props.agent.session_id) return
  hoja.value = false
  abrirAutonomia(props.agent.session_id, nivel)
}

const hoja = ref(false)
const panel = ref<HTMLElement | null>(null)
const { onKeydown } = useFocusTrap(panel, () => hoja.value, { onEscape: () => (hoja.value = false) })
</script>

<template>
  <div class="auto-sel">
    <template v-if="desktop">
      <SegControl
        :model-value="(actual ?? '') as Nivel"
        :options="opciones"
        :label="t('hojas.autonomia.selector')"
        :disabled="!!motivo"
        @update:model-value="elegir"
      />
      <p class="auto-ayuda" :class="{ 'auto-ayuda--motivo': !!motivo }">{{ ayuda }}</p>
    </template>
    <template v-else>
      <button type="button" class="auto-abrir" :class="{ 'auto-abrir--auto': actual === 'auto' }" @click="hoja = true">
        <Icon name="lock" :size="15" />
        <span class="auto-abrir-t">{{ t('tablero.agente.autonomia') }}</span>
        <span class="auto-abrir-n">{{ etiquetaModo(agent.modo) }}</span>
        <Icon name="chevron" :size="13" class="auto-abrir-f" />
      </button>
      <Teleport to="body">
        <Transition name="aus">
          <div v-if="hoja" class="sheet-root aus-bg" @keydown="onKeydown">
            <div class="sheet-scrim" @click="hoja = false" />
            <div ref="panel" class="sheet-panel aus" role="dialog" aria-modal="true" aria-labelledby="aus-t">
              <span class="sheet-grip" aria-hidden="true" />
              <h3 id="aus-t" class="sheet-title">{{ t('hojas.autonomia.hojaTitulo') }}</h3>
              <p v-if="motivo" class="auto-motivo" role="status">{{ motivo }}</p>
              <div class="auto-filas" role="radiogroup" :aria-label="t('hojas.autonomia.selector')">
                <button
                  v-for="n in NIVELES"
                  :key="n"
                  type="button"
                  role="radio"
                  class="auto-fila"
                  :class="{ 'auto-fila--auto': n === 'auto' }"
                  :aria-checked="n === actual"
                  :disabled="!!motivo"
                  @click="elegir(n)"
                >
                  <span class="auto-fila-t">{{ etiquetaNivel(n) }}</span>
                  <span class="auto-fila-d">{{ ayudaNivel(n) }}</span>
                  <Icon v-if="n === actual" name="check" :size="16" class="auto-fila-c" />
                </button>
              </div>
            </div>
          </div>
        </Transition>
      </Teleport>
    </template>
    <template v-if="autonomiaSheet.sid === agent.session_id">
      <AutonomiaPinSheet />
      <AutonomiaConfirmSheet />
    </template>
  </div>
</template>

<style scoped>
.auto-sel {
  display: grid;
  gap: 6px;
  margin-top: 8px;
}
.auto-ayuda {
  margin: 0;
  font-size: var(--t-sm);
  line-height: 1.45;
  color: var(--text-3);
  text-wrap: pretty;
}
.auto-ayuda--motivo {
  color: var(--text-2);
}
.auto-abrir {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  font-weight: 560;
  color: var(--text-2);
  background: color-mix(in srgb, var(--bg-2) 70%, transparent);
  touch-action: manipulation;
  transition: scale 0.25s var(--spring), background 0.2s;
}
.auto-abrir:active {
  scale: var(--press-scale);
}
.auto-abrir-t {
  flex: none;
}
.auto-abrir-n {
  flex: 1;
  min-width: 0;
  text-align: right;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.auto-abrir--auto .auto-abrir-n {
  color: var(--miel);
}
.auto-abrir-f {
  flex: none;
  color: var(--text-3);
}
.aus-bg {
  z-index: var(--z-modal);
}
.aus {
  width: 100%;
  box-sizing: border-box;
  display: grid;
  gap: 12px;
}
.auto-motivo {
  margin: 0;
  font-size: var(--t-md);
  color: var(--text-2);
}
.auto-filas {
  display: grid;
  gap: 8px;
}
.auto-fila {
  position: relative;
  display: grid;
  gap: 3px;
  min-height: 64px;
  padding: 12px 44px 12px 14px;
  text-align: left;
  border-radius: var(--r-lg);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
  touch-action: manipulation;
  transition: scale 0.25s var(--spring), background 0.2s, box-shadow 0.2s;
}
.auto-fila:active:not(:disabled) {
  scale: var(--press-scale);
}
.auto-fila:disabled {
  opacity: 0.55;
}
.auto-fila[aria-checked='true'] {
  background: var(--surface);
  box-shadow: var(--sombra-aro-accent);
}
.auto-fila--auto[aria-checked='true'] {
  box-shadow: var(--sombra-aro-bloqueado);
}
.auto-fila-t {
  font-size: var(--t-lg);
  font-weight: 620;
  color: var(--text);
}
.auto-fila-d {
  font-size: var(--t-md);
  line-height: 1.4;
  color: var(--text-3);
  text-wrap: pretty;
}
.auto-fila-c {
  position: absolute;
  top: 14px;
  right: 14px;
  color: var(--accent);
}
.auto-fila--auto .auto-fila-c {
  color: var(--miel);
}
@media (min-width: 720px) {
  .aus {
    width: 400px;
  }
}
.aus-enter-active { transition: opacity 0.22s; }
.aus-enter-active .aus { transition: transform 0.48s var(--ease-sheet); }
.aus-leave-active { transition: opacity 0.18s; }
.aus-enter-from, .aus-leave-to { opacity: 0; }
.aus-enter-from .aus { transform: translateY(36px); }
:root[data-motion='soft'] .aus-enter-from .aus { transform: none; }
@media (prefers-reduced-motion: reduce) {
  .aus-enter-active .aus { transition: none; }
  .aus-enter-from .aus { transform: none; }
}
</style>
