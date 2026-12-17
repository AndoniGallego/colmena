<script setup lang="ts">
import { t } from '../../i18n'

/** Quién lanzó esta abeja, en texto chico (modelo plano: sin flecha ni sangría). */
defineProps<{ madre: string }>()
</script>

<template>
  <span class="marca" data-hija>
{{ t('notch.donde.hijaDe', { madre }) }}
  </span>
</template>

<style scoped>
.marca {
  flex: 0 1 auto;
  min-width: 0;
  font-size: var(--t-xs);
  color: var(--text-3);
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
