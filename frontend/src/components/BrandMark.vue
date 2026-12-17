<script setup lang="ts">
// La marca de Colmena es el panal (decisión de Ando, 16/12): una sola versión en la barra, el login y el cargador.
import { MARK_DEFAULTS, type MarkProps } from './logo/marca'
import LogoPanal from './logo/LogoPanal.vue'

const props = withDefaults(defineProps<MarkProps>(), MARK_DEFAULTS)
</script>

<template>
  <LogoPanal v-bind="props" class="brand-mark" :class="{ off: !live, glow: size >= 40 }" />
</template>

<style>
.brand-mark {
  --mark-ink: var(--text);
  --mark-lit: var(--accent);
  --mark-dim: color-mix(in srgb, var(--text) 15%, transparent);
  --mark-alert: var(--st-blocked);
}
:root[data-theme='dark'] .brand-mark.glow .lit {
  filter: drop-shadow(0 0 2.2px color-mix(in srgb, var(--mark-lit) 55%, transparent));
}
.brand-mark.off {
  --mark-lit: var(--text-3);
}
</style>
