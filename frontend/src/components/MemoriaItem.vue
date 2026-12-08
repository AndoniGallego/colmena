<script setup lang="ts">
import type { MemoriaEngram } from '../api/engramOrdenApi'

defineProps<{ m: MemoriaEngram }>()
</script>

<template>
  <li class="mi">
    <div class="mi-txt">
      <span class="mi-t">{{ m.titulo }}</span>
      <span class="mi-meta">{{ m.tipo }}<template v-if="m.fecha"> · {{ m.fecha }}</template></span>
      <span v-if="m.extracto" class="mi-ex">{{ m.extracto }}</span>
    </div>
    <div class="mi-acc"><slot /></div>
  </li>
</template>

<style scoped>
.mi { display: flex; flex-direction: column; gap: 10px; padding: 12px 0; min-width: 0; }
.mi + .mi { border-top: 1px solid var(--line); }
.mi-txt { display: grid; gap: 3px; min-width: 0; }
.mi-t { font-size: var(--t-lg); font-weight: 540; color: var(--text); overflow-wrap: anywhere; text-wrap: pretty; }
.mi-meta { font-size: var(--t-sm); color: var(--text-3); font-variant-numeric: tabular-nums; }
.mi-ex {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: var(--t-sm);
  line-height: 1.45;
  color: var(--text-4);
  overflow-wrap: anywhere;
}
.mi-acc { display: flex; flex-wrap: wrap; gap: 8px; }
.mi-acc:empty { display: none; }
@media (min-width: 1024px) {
  .mi { flex-direction: row; align-items: center; justify-content: space-between; gap: 20px; }
  .mi-acc { flex: none; }
}
</style>
