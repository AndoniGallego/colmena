<script setup lang="ts">
import { lugarDe, type SesionNotch } from '../../lib/notchCeldas'
import { t } from '../../i18n'

/** La línea chica y gris de arriba del título: «workspace · pestaña», y quién la lanzó si no está a la vista. */
defineProps<{ sesion: Pick<SesionNotch, 'workspace' | 'pestana' | 'titulo'>; madre?: string | null }>()
</script>

<template>
  <span v-if="lugarDe(sesion) || madre" class="lugar" data-lugar>{{ [lugarDe(sesion), madre ? t('notch.donde.hijaDe', { madre }) : ''].filter(Boolean).join(' · ') }}</span>
</template>

<style scoped>
.lugar {
  display: block;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--t-xs);
  line-height: 1.3;
  font-weight: 400;
  color: var(--text-3);
}
</style>
