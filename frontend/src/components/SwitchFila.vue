<script setup lang="ts">
/** Fila con interruptor: el texto explica qué se prende, el switch muestra cómo está. */
defineProps<{ on: boolean; label: string; hint?: string; disabled?: boolean }>()
const emit = defineEmits<{ cambiar: [on: boolean] }>()
</script>

<template>
  <button type="button" class="sw-row hit" role="switch" :aria-checked="on" :disabled="disabled" @click="emit('cambiar', !on)">
    <span class="sw-txt">{{ label }}<small v-if="hint">{{ hint }}</small></span>
    <i class="sw" aria-hidden="true" />
  </button>
</template>

<style scoped>
.sw-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 6px 0;
  text-align: left;
  font-size: var(--t-md);
  color: var(--text-2);
  touch-action: manipulation;
  transition: color 0.2s;
}
.sw-row:disabled { opacity: 0.6; }
.sw-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--r-sm); }
.sw-txt { display: grid; gap: 1px; min-width: 0; }
.sw-txt small { font-size: var(--t-xs); color: var(--text-4); }
.sw {
  position: relative;
  flex: none;
  width: 34px;
  height: 20px;
  border-radius: var(--r-pill);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
  transition: background 0.3s, box-shadow 0.3s;
}
.sw::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: var(--r-circulo);
  background: var(--text-3);
  transition: translate 0.45s var(--spring), background 0.3s;
}
.sw-row[aria-checked='true'] .sw { background: var(--accent-fill); box-shadow: none; }
.sw-row[aria-checked='true'] .sw::after { translate: 14px 0; background: var(--accent-fill-ink); }
.sw-row:active .sw::after { scale: 1.15 1; }
@media (hover: hover) and (pointer: fine) {
  .sw-row:hover { color: var(--text); }
}
@media (prefers-reduced-motion: reduce) {
  .sw::after { transition: background 0.3s; }
}
</style>
