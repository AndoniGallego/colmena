<script setup lang="ts">
import { computed } from 'vue'
import { ESTADOS, type EstadoVisual } from '../lib/estadoVisual'
import CeldaEstado from './CeldaEstado.vue'
import Icon from './Icon.vue'

const props = defineProps<{ status: EstadoVisual; small?: boolean; label?: string }>()
const ap = computed(() => ESTADOS[props.status] ?? ESTADOS.unknown)
const text = computed(() => props.label ?? ap.value.texto)
</script>

<template>
  <span class="pill" :class="{ small }" :data-st="ap.tono" :data-estado="status">
    <span class="glyph">
      <Icon v-if="ap.icono" :name="ap.icono" :size="small ? 11 : 12" />
      <CeldaEstado v-else :status="status" :size="small ? 8 : 10" />
    </span>
    <Transition name="lbl" mode="out-in">
      <span :key="text" class="text">{{ text }}</span>
    </Transition>
  </span>
</template>

<style scoped>
.pill {
  --c: var(--st-idle);
  --bg: var(--st-idle-soft);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 9px 0 7px;
  border-radius: var(--r-pill);
  color: var(--c);
  background: var(--bg);
  font-size: var(--t-sm);
  font-weight: 560;
  letter-spacing: 0.01em;
  white-space: nowrap;
  overflow: hidden;
  position: relative;
  transition: color 0.5s var(--ease-out), background-color 0.5s var(--ease-out);
}
.pill.small {
  height: 19px;
  font-size: var(--t-xs);
  padding: 0 7px 0 6px;
  gap: 5px;
}
.pill[data-st='working'] { --c: var(--st-working); --bg: var(--st-working-soft); }
.pill[data-st='danger'] { --c: var(--danger); --bg: var(--danger-soft); }
.pill[data-st='blocked'] { --c: var(--st-blocked); --bg: var(--st-blocked-soft); }
.pill[data-st='done'] { --c: var(--st-done); --bg: var(--st-done-soft); }
.pill[data-st='unknown'] { --c: var(--st-unknown); --bg: transparent; box-shadow: var(--sombra-aro-2); }

.text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.glyph {
  flex: none;
  display: grid;
  place-items: center;
  width: 12px;
}
.pill[data-estado='necesita'] .glyph,
.pill[data-estado='trabada'] .glyph {
  animation: nudge 4.2s var(--ease-in-out) infinite;
  transform-origin: 50% 80%;
}
@keyframes nudge {
  0%, 82%, 100% { transform: rotate(0); }
  86% { transform: rotate(-14deg); }
  90% { transform: rotate(11deg); }
  94% { transform: rotate(-6deg); }
}
@media (prefers-reduced-motion: reduce) {
  .pill .glyph {
    animation: none;
  }
}
:root[data-motion='soft'] .pill .glyph,
:root[data-motion='soft'] .pill::after {
  animation: none;
}
.lbl-enter-active { transition: transform 0.35s var(--ease-out), opacity 0.25s; }
.lbl-leave-active { transition: transform 0.18s ease-in, opacity 0.15s; }
.lbl-enter-from { transform: translateY(8px); opacity: 0; }
.lbl-leave-to { transform: translateY(-8px); opacity: 0; }
</style>
