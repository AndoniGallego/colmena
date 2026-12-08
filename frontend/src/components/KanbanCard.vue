<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import type { Kanban } from '../lib/kanban'

const props = defineProps<{ data: Kanban }>()

// El scroll horizontal solo necesita foco de teclado cuando hay columnas fuera de vista.
const cols = ref<HTMLElement | null>(null)
const desborda = ref(false)
let ro: ResizeObserver | null = null
const medir = () => {
  const el = cols.value
  desborda.value = !!el && el.scrollWidth > el.clientWidth
}
onMounted(() => {
  medir()
  if (typeof ResizeObserver !== 'undefined' && cols.value) {
    ro = new ResizeObserver(medir)
    ro.observe(cols.value)
  }
})
onBeforeUnmount(() => ro?.disconnect())
// Si cambian los datos sin que cambie el tamaño de la caja, el ResizeObserver no avisa.
watch(
  () => props.data,
  () => nextTick(medir),
  { deep: true, flush: 'post' },
)

const total = computed(() => props.data.columnas.reduce((n, c) => n + c.tarjetas.length, 0))
const titulo = computed(() => props.data.titulo || t('tarjetas.kanban.tablero'))
</script>

<template>
  <section class="kanban ui-card" :aria-label="t('tarjetas.kanban.aria', { titulo })">
    <header class="top">
      <p class="titulo">{{ titulo }}</p>
      <span class="cuenta">{{ t('tarjetas.kanban.tarjetas', { n: total }, total) }}</span>
    </header>
    <div ref="cols" class="cols" role="region" :tabindex="desborda ? 0 : undefined" :aria-label="t('tarjetas.kanban.columnas')">
      <section v-for="(c, i) in data.columnas" :key="i" class="col">
        <h3 class="col-top">
          <span class="col-nombre">{{ c.nombre }}</span>
          <span class="col-cuenta">{{ c.tarjetas.length }}</span>
        </h3>
        <ul v-if="c.tarjetas.length" class="tarjetas">
          <li v-for="(k, j) in c.tarjetas" :key="j" class="tarjeta">
            <span class="texto">{{ k.texto }}</span>
            <span v-if="k.detalle" class="detalle">{{ k.detalle }}</span>
          </li>
        </ul>
        <p v-else class="vacia">{{ t('tarjetas.kanban.vacia') }}</p>
      </section>
    </div>
  </section>
</template>

<style scoped>
.kanban {
  display: grid;
  gap: 8px;
  padding: 10px 0 12px;
  min-width: 0;
  background: var(--surface-2);
}
.top {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 0 12px;
}
.titulo {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: var(--t-md);
  font-weight: 600;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.cuenta {
  flex: none;
  font-size: var(--t-sm);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.cols {
  display: flex;
  gap: 8px;
  min-width: 0;
  padding: 2px 12px 4px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x proximity;
  scroll-padding-inline: 12px;
  border-radius: var(--r-md);
}
.cols:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.col {
  flex: 0 0 min(232px, 78%);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 8px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
  scroll-snap-align: start;
}
.col-top {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  padding: 0 2px;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--text-2);
}
.col-nombre {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.col-cuenta {
  flex: none;
  font-weight: 500;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.tarjetas {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.tarjeta {
  display: grid;
  gap: 2px;
  min-width: 0;
  padding: 7px 9px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
  font-size: var(--t-md);
}
.texto,
.detalle {
  min-width: 0;
  overflow-wrap: anywhere;
}
.detalle {
  font-size: var(--t-sm);
  color: var(--text-2);
}
.vacia {
  margin: 0;
  padding: 6px 2px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
</style>
