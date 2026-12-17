<script setup lang="ts">
import { computed } from 'vue'
import { ESTADOS, type EstadoVisual } from '../lib/estadoVisual'

const props = withDefaults(defineProps<{ status: EstadoVisual; size?: 8 | 10 }>(), { size: 8 })
const tono = computed(() => (ESTADOS[props.status] ?? ESTADOS.unknown).tono)
const late = computed(() => (props.status === 'trabajando' ? 'working' : 'false'))
</script>

<template>
  <i class="celda" :class="`s${size}`" :data-st="tono" :data-late="late" aria-hidden="true" />
</template>

<style scoped>
.celda {
  --c: var(--st-idle);
  --dur-late-working: 1.8s;
  display: block;
  flex: none;
  background: var(--c);
  clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%);
  transition: background-color var(--dur-3) var(--mov-entra);
}
/* Hexágono de punta arriba: el ancho es ~0,87 del alto; cuadrado se achata y a 8 px se lee como un círculo. */
.celda.s8 { width: 8px; height: 9px; }
.celda.s10 { width: 10px; height: 11.5px; }
.celda[data-st='working'] { --c: var(--st-working); }
.celda[data-st='danger'] { --c: var(--danger); }
.celda[data-st='blocked'] { --c: var(--st-blocked); }
.celda[data-st='done'] { --c: var(--st-done); }
.celda[data-st='unknown'] { --c: var(--st-unknown); opacity: 0.6; }
.celda[data-late='working'] { animation: celda-late var(--dur-late-working) infinite; }
@keyframes celda-late {
  0%, 100% { transform: scale(0.78); opacity: 0.55; animation-timing-function: var(--mov-asienta); }
  40% { transform: scale(1); opacity: 1; animation-timing-function: var(--mov-sale); }
}
@media (prefers-reduced-motion: reduce) {
  .celda[data-late] { animation: none; }
}
:root[data-motion='soft'] .celda[data-late] {
  animation: none;
}
</style>
