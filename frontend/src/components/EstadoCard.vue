<script setup lang="ts">
import type { Estado } from '../lib/estado'
import { t } from '../i18n'
import EstadoLineas from './EstadoLineas.vue'

defineProps<{ data: Estado }>()
</script>

<template>
  <aside class="estado-card ui-card" :aria-label="t('tarjetas.estado.aria')">
    <EstadoLineas :estado="data" />
  </aside>
</template>

<style scoped>
.estado-card {
  padding: 8px 12px;
  min-width: 0;
  background: var(--surface-2);
}
</style>
