<script setup lang="ts">
import { computed, nextTick, watch } from 'vue'
import { avisosAccion, enfocarAviso, pausarAviso, reanudarAviso } from '../state/avisoAccion'

const anuncio = computed(() => avisosAccion[avisosAccion.length - 1]?.texto ?? '')

function saleElFoco(e: FocusEvent, id: string) {
  const dentro = e.currentTarget as HTMLElement
  if (e.relatedTarget instanceof Node && dentro.contains(e.relatedTarget)) return
  reanudarAviso(id, 'foco')
}

watch(enfocarAviso, async (id) => {
  if (!id) return
  await nextTick()
  document.querySelector<HTMLElement>(`[data-aviso-id="${id}"] button`)?.focus()
})
</script>

<template>
  <Teleport to="body">
    <p class="aviso-sr" role="status" aria-live="polite">{{ anuncio }}</p>
    <div class="avisos-accion">
      <TransitionGroup name="aviso-accion">
        <div
          v-for="a in avisosAccion"
          :key="a.id"
          class="aviso-accion"
          :data-aviso-id="a.id"
          @pointerenter="pausarAviso(a.id, 'puntero')"
          @pointerleave="reanudarAviso(a.id, 'puntero')"
          @focusin="pausarAviso(a.id, 'foco')"
          @focusout="saleElFoco($event, a.id)"
        >
          <span class="aviso-accion-txt">{{ a.texto }}</span>
          <button v-if="a.accion" type="button" class="aviso-accion-btn" @click="a.tocar()">{{ a.accion.label }}</button>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<style scoped>
.aviso-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.avisos-accion {
  position: fixed;
  z-index: var(--z-aviso);
  left: 50%;
  translate: -50% 0;
  bottom: calc(76px + env(safe-area-inset-bottom));
  display: grid;
  gap: 8px;
  width: min(92vw, 420px);
  pointer-events: none;
}
@media (min-width: 1024px) {
  .avisos-accion {
    bottom: 24px;
  }
}
.aviso-accion {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 6px 4px 14px;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  border: 1px solid var(--line-2);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  font-size: var(--t-md);
  color: var(--text);
  text-wrap: pretty;
}
.aviso-accion-txt {
  padding: 10px 0;
  min-width: 0;
  overflow-wrap: anywhere;
}
.aviso-accion-btn {
  flex: none;
  min-height: 44px;
  min-width: 44px;
  padding: 0 14px;
  border: 0;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-weight: 600;
  touch-action: manipulation;
  cursor: pointer;
  transition: scale 0.15s var(--ease-out), background-color 0.15s var(--ease-out);
}
.aviso-accion-btn:active {
  scale: var(--press-scale);
}
.aviso-accion-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .aviso-accion-btn:hover {
    background: var(--accent-soft);
  }
}
.aviso-accion-enter-active {
  transition: opacity 0.18s var(--ease-out), transform 0.18s var(--ease-out);
}
.aviso-accion-leave-active {
  transition: opacity 0.12s linear;
}
.aviso-accion-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.aviso-accion-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .aviso-accion-enter-active,
  .aviso-accion-leave-active,
  .aviso-accion-btn {
    transition: none;
  }
}
</style>
