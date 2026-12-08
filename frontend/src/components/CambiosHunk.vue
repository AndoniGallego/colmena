<script setup lang="ts">
import { computed } from 'vue'
import type { Hunk } from '../api/indiceApi'
import { t } from '../i18n'

const props = defineProps<{
  hunk: Hunk
  n: number
  accion: 'preparar' | 'sacar' | ''
  disabled: boolean
  /** Se puede descartar (solo lo sin preparar). */
  descartable?: boolean
  /** Primer toque de Descartar hecho: el próximo descarta. */
  armado?: boolean
}>()
const emit = defineEmits<{ hacer: []; descartar: [] }>()

const lineas = computed(() =>
  props.hunk.lineas.map((x) => ({ k: x[0] === '+' ? 'add' : x[0] === '-' ? 'del' : 'ctx', t: x.slice(1) })),
)
</script>

<template>
  <article class="hunk" data-test="hunk" :aria-label="t('cambios.hunk.parte', { n })">
    <header class="hh">
      <span class="pos mono">{{ hunk.encabezado.replace(/^@@ (.*?) @@.*$/, '$1') }}</span>
      <span class="cuenta mono"><span class="mas">+{{ hunk.adds }}</span> <span class="menos">−{{ hunk.dels }}</span></span>
      <button
        v-if="descartable"
        type="button"
        class="btn hit"
        :class="armado ? 'btn-danger' : 'btn-danger-soft'"
        data-test="hunk-descartar"
        :aria-label="armado ? t('cambios.hunk.confirmarDescartar', { n }) : t('cambios.hunk.descartar', { n })"
        :disabled="disabled"
        @click="emit('descartar')"
      >{{ armado ? t('cambios.hunk.seguro') : t('cambios.hunk.descartarBtn') }}</button>
      <button
        v-if="accion"
        type="button"
        class="btn hit"
        :class="accion === 'preparar' ? 'miel' : 'btn-ghost'"
        data-test="hunk-accion"
        :disabled="disabled"
        @click="emit('hacer')"
      >{{ accion === 'preparar' ? t('cambios.hunk.preparar') : t('cambios.hunk.sacar') }}</button>
    </header>
    <div class="cod mono">
      <div v-for="(l, i) in lineas" :key="i" class="ln" :class="l.k"><span class="sig">{{ l.k === 'add' ? '+' : l.k === 'del' ? '−' : '' }}</span><span class="txt">{{ l.t || ' ' }}</span></div>
    </div>
  </article>
</template>

<style scoped>
.hunk { border-radius: var(--r-md); background: var(--surface); box-shadow: var(--sombra-aro-2); overflow: hidden; }
.hh { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 4px 6px 4px 12px; border-bottom: 1px solid var(--line); font-size: var(--t-sm); color: var(--text-3); }
.pos { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cuenta { flex: none; font-variant-numeric: tabular-nums; }
.mas { color: var(--st-done); }
.menos { color: var(--danger); }
.btn { flex: none; min-height: 32px; padding: 0 12px; font-size: var(--t-md); touch-action: manipulation; }
.btn.miel { color: var(--text); background: var(--miel-soft); }
.cod { overflow-x: auto; overscroll-behavior-x: contain; font-size: var(--t-sm); line-height: 1.55; padding: 4px 0; }
.ln { display: flex; min-width: max-content; white-space: pre; }
.sig { flex: none; width: 2.5ch; padding-left: 0.5ch; color: var(--text-4); user-select: none; }
.txt { padding-right: 12px; }
.ln.add { background: color-mix(in srgb, var(--st-done-soft) 80%, transparent); }
.ln.add .sig, .ln.add .txt { color: var(--st-done); }
.ln.del { background: color-mix(in srgb, var(--danger-soft) 80%, transparent); }
.ln.del .sig, .ln.del .txt { color: var(--danger); }
@media (hover: hover) and (pointer: fine) {
  .btn.miel:hover:not(:disabled) { background: color-mix(in srgb, var(--miel) 30%, transparent); }
}
</style>
