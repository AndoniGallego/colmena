<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { etiquetaNivel } from '../lib/modoPermisos'
import { autonomiaSheet, cerrarAutonomia, confirmarAutonomia } from '../state/autonomia'
import Icon from './Icon.vue'

const panel = ref<HTMLElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
const abierta = () => autonomiaSheet.paso === 'confirmar'
const { onKeydown } = useFocusTrap(panel, abierta, {
  onEscape: () => {
    if (!autonomiaSheet.busy) cerrarAutonomia()
  },
  initial: () => cancelBtn.value,
})
</script>

<template>
  <Teleport to="body">
    <Transition name="ac">
      <div v-if="autonomiaSheet.paso === 'confirmar' && autonomiaSheet.nivel" class="sheet-root ac-bg" @keydown="onKeydown">
        <div class="sheet-scrim" @click="!autonomiaSheet.busy && cerrarAutonomia()" />
        <div ref="panel" class="sheet-panel ac" role="dialog" aria-modal="true" aria-labelledby="ac-t" aria-describedby="ac-d">
          <h3 id="ac-t" class="sheet-title">{{ t('hojas.autonomia.cambiarTitulo', { nivel: etiquetaNivel(autonomiaSheet.nivel) }) }}</h3>
          <p id="ac-d">{{ t('hojas.autonomia.cambiarNota') }}</p>
          <p v-if="autonomiaSheet.error" class="ac-error" role="alert">{{ autonomiaSheet.error }}</p>
          <div class="sheet-actions ac-actions">
            <button ref="cancelBtn" type="button" class="btn btn-ghost" :disabled="autonomiaSheet.busy" @click="cerrarAutonomia()">{{ t('comun.cancelar') }}</button>
            <button type="button" class="btn btn-primary" data-autonomia-confirmar :disabled="autonomiaSheet.busy" @click="confirmarAutonomia()">
              <Icon name="refresh" :size="14" /> {{ autonomiaSheet.busy ? t('hojas.autonomia.cambiando') : t('hojas.autonomia.cambiar') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.ac-bg {
  z-index: var(--z-modal);
}
.ac {
  width: 100%;
  box-sizing: border-box;
  display: grid;
  justify-items: start;
  gap: 10px;
}
p {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.5;
  color: var(--text-2);
  text-wrap: pretty;
}
.ac-error {
  color: var(--danger);
  font-size: var(--t-md);
}
.ac-actions {
  justify-self: stretch;
  margin-top: 8px;
}
.ac-actions .btn {
  min-height: 44px;
  touch-action: manipulation;
}
@media (min-width: 720px) {
  .ac {
    width: 400px;
  }
  .ac-actions {
    justify-content: flex-end;
  }
}
.ac-enter-active { transition: opacity 0.22s; }
.ac-enter-active .ac { transition: transform 0.48s var(--ease-sheet); }
.ac-leave-active { transition: opacity 0.18s; }
.ac-enter-from, .ac-leave-to { opacity: 0; }
.ac-enter-from .ac { transform: translateY(36px); }
@media (min-width: 720px) {
  .ac-enter-from .ac { transform: scale(0.94); }
}
:root[data-motion='soft'] .ac-enter-from .ac { transform: none; }
@media (prefers-reduced-motion: reduce) {
  .ac-enter-active .ac { transition: none; }
  .ac-enter-from .ac { transform: none; }
}
</style>
