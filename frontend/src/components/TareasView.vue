<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { desktop } from '../lib/viewport'
import { closeTareas } from '../state/tareas'
import Icon from './Icon.vue'
import TrabajadoresCursor from './TrabajadoresCursor.vue'
import ViewFrame from './ViewFrame.vue'

const frame = ref<{ $el: HTMLElement } | null>(null)
const panel = computed(() => frame.value?.$el ?? null)
const backBtn = ref<HTMLButtonElement | null>(null)

const { onKeydown } = useFocusTrap(panel, () => true, { onEscape: closeTareas, initial: () => backBtn.value })
</script>

<template>
  <ViewFrame
    ref="frame"
    class="tv"
    :class="{ desk: desktop }"
    role="dialog"
    aria-modal="true"
    :aria-label="t('hojas.tareas.titulo')"
    tabindex="-1"
    :title="t('hojas.tareas.titulo')"
    sticky-head
    show-back
    :back-icon="desktop ? 'close' : 'back'"
    :back-label="desktop ? t('hojas.tareas.cerrar') : t('hojas.volver')"
    @back="closeTareas"
    @keydown="onKeydown"
  >
    <template #back>
      <button ref="backBtn" type="button" class="btn btn-back btn-icon" :class="{ 'btn-back--wide': desktop }" :aria-label="desktop ? t('hojas.tareas.cerrar') : t('hojas.volver')" @click="closeTareas">
        <Icon :name="desktop ? 'close' : 'back'" :size="18" />
        <span v-if="desktop" class="esc mono" data-i18n-ignorar>Esc</span>
      </button>
    </template>

    <div class="tv-body">
      <TrabajadoresCursor />
    </div>
  </ViewFrame>
</template>

<style scoped>
.tv { position: fixed; inset: 0; z-index: var(--z-vista); background-image: radial-gradient(1000px 420px at 0% -10%, var(--accent-soft), transparent 60%); outline: none; overflow: hidden; }
.tv :deep(.vf-body) { flex: 1; min-height: 0; padding: 0; gap: 0; overflow: hidden; }
.tv-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--view-pad-top) var(--gutter) calc(40px + env(safe-area-inset-bottom));
  padding-left: max(var(--gutter), env(safe-area-inset-left));
  padding-right: max(var(--gutter), env(safe-area-inset-right));
  display: grid;
  gap: 18px;
  max-width: var(--read-max);
  width: 100%;
  margin: 0 auto;
  align-content: start;
}
.desk .tv-body { padding-top: 28px; }
</style>
