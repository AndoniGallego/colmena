<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import Icon from './Icon.vue'

const props = defineProps<{ open: boolean; busy?: boolean }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const panel = ref<HTMLElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
const { onKeydown } = useFocusTrap(panel, () => props.open, {
  onEscape: () => {
    if (!props.busy) emit('cancel')
  },
  initial: () => cancelBtn.value,
})
</script>

<template>
  <Teleport to="body">
    <Transition name="sd">
      <div v-if="open" class="sheet-root sd-bg" @keydown="onKeydown">
        <div class="sheet-scrim" @click="!busy && emit('cancel')" />
        <div ref="panel" class="sheet-panel sd" role="dialog" aria-modal="true" aria-labelledby="sd-t" aria-describedby="sd-d">
          <span class="sd-ic"><Icon name="branch" :size="20" /></span>
          <h3 id="sd-t" class="sheet-title">{{ t('hojas.seguir.titulo') }}</h3>
          <p id="sd-d">{{ t('hojas.seguir.nota') }}</p>
          <div class="sheet-actions sd-actions">
            <button ref="cancelBtn" type="button" class="btn btn-ghost" :disabled="busy" @click="emit('cancel')">{{ t('hojas.seguir.no') }}</button>
            <button type="button" class="btn btn-primary" data-seguir-abrir :disabled="busy" @click="emit('confirm')">
              <Icon name="branch" :size="14" /> {{ busy ? t('hojas.seguir.abriendo') : t('hojas.seguir.abrir') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sd-bg {
  z-index: var(--z-modal);
}
.sd {
  width: 100%;
  box-sizing: border-box;
  display: grid;
  justify-items: start;
  gap: 10px;
}
.sd-ic {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: var(--r-lg);
  color: var(--miel);
  background: var(--miel-soft);
}
p {
  margin: 0;
  font-size: var(--t-lg);
  line-height: 1.5;
  color: var(--text-2);
  text-wrap: pretty;
}
.sd-actions {
  justify-self: stretch;
  margin-top: 8px;
}
.sd-actions .btn {
  min-height: 44px;
  touch-action: manipulation;
}
@media (min-width: 720px) {
  .sd {
    width: 400px;
  }
  .sd-actions {
    justify-content: flex-end;
  }
}
.sd-enter-active { transition: opacity 0.22s; }
.sd-enter-active .sd { transition: transform 0.48s var(--ease-sheet); }
.sd-leave-active { transition: opacity 0.18s; }
.sd-enter-from, .sd-leave-to { opacity: 0; }
.sd-enter-from .sd { transform: translateY(36px); }
@media (min-width: 720px) {
  .sd-enter-from .sd { transform: scale(0.94); }
}
:root[data-motion='soft'] .sd-enter-from .sd { transform: none; }
@media (prefers-reduced-motion: reduce) {
  .sd-enter-active .sd { transition: none; }
  .sd-enter-from .sd { transform: none; }
}
</style>
