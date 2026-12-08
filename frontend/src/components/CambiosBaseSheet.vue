<script setup lang="ts">
import type { BaseCandidata } from '../api/cambiosApi'
import { t } from '../i18n'
import DiffComentarioSheet from './DiffComentarioSheet.vue'

defineProps<{ open: boolean; candidatas: BaseCandidata[]; base: string; automatica: string; manual: boolean }>()
const emit = defineEmits<{ close: []; elegir: [base: string | null] }>()

const commits = (n: number) => t('cambios.base.propios', { n }, n)
</script>

<template>
  <DiffComentarioSheet :open="open" :titulo="t('cambios.base.titulo')" test-id="base-sheet" @close="emit('close')">
    <ul class="cands" role="listbox" :aria-label="t('cambios.base.ramas')">
      <li v-for="c in candidatas" :key="c.ref">
        <button
          type="button"
          class="cand"
          role="option"
          data-test="base-candidata"
          :aria-selected="c.nombre === base"
          @click="emit('elegir', c.nombre)"
        >
          <span class="nom mono">{{ c.nombre }}</span>
          <span v-if="c.nombre === automatica" class="auto">({{ t('cambios.base.automatica') }})</span>
          <span class="grow" />
          <span class="cuenta">{{ commits(c.propios) }}</span>
        </button>
      </li>
    </ul>
    <p v-if="!candidatas.length" class="vacio">{{ t('cambios.base.ninguna') }}</p>
    <div class="sheet-actions">
      <button type="button" class="btn btn-ghost" @click="emit('close')">{{ t('comun.cerrar') }}</button>
      <button v-if="manual" type="button" class="btn btn-primary" data-test="base-auto" @click="emit('elegir', null)">{{ t('cambios.base.volver') }}</button>
    </div>
  </DiffComentarioSheet>
</template>

<style scoped>
.cands { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: min(52dvh, 420px); overflow-y: auto; overscroll-behavior: contain; }
.cand { width: 100%; display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 0 12px; border-radius: var(--r-md); text-align: left; font-size: var(--t-lg); color: var(--text-2); touch-action: manipulation; }
.cand[aria-selected='true'] { background: var(--accent-soft); color: var(--text); box-shadow: var(--sombra-aro-accent-45); }
.nom { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.auto { flex: none; font-size: var(--t-sm); color: var(--text-4); }
.grow { flex: 1; }
.cuenta { flex: none; font-size: var(--t-sm); color: var(--text-3, var(--text-2)); }
.vacio { margin: 0; font-size: var(--t-md); color: var(--text-3); }
@media (hover: hover) and (pointer: fine) {
  .cand:hover { background: var(--surface-2); }
}
</style>
