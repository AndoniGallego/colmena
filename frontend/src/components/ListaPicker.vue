<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'

export interface FilaPicker {
  clave: string
  etiqueta: string
  detalle?: string
  marca?: string
}

const props = defineProps<{
  id: string
  label: string
  filas: FilaPicker[]
  activo: number
  cargando?: boolean
  buscando?: string
  vacio?: string
  error?: string | null
  pie?: string | null
}>()
const emit = defineEmits<{ elegir: [i: number]; marcar: [i: number] }>()

const lista = ref<HTMLElement | null>(null)

watch(
  () => props.activo,
  (i) =>
    nextTick(() => {
      const el = lista.value?.querySelector<HTMLElement>(`[data-i="${i}"]`)
      el?.scrollIntoView?.({ block: 'nearest' })
    }),
)
</script>

<template>
  <div class="picker">
    <ul v-if="filas.length" :id="id" ref="lista" role="listbox" :aria-label="label">
      <li
        v-for="(f, i) in filas"
        :id="`${id}-${i}`"
        :key="f.clave"
        :data-i="i"
        role="option"
        :aria-selected="i === activo ? 'true' : 'false'"
        :class="{ activo: i === activo }"
        @mousedown.prevent
        @mousemove="i !== activo && emit('marcar', i)"
        @click="emit('elegir', i)"
      >
        <span class="nombre">{{ f.etiqueta }}</span>
        <span v-if="f.detalle" class="detalle">{{ f.detalle }}</span>
        <span v-if="f.marca" class="marca">{{ f.marca }}</span>
      </li>
    </ul>
    <p v-if="error" class="estado error" role="alert"><Icon name="warn" :size="12" /> {{ error }}</p>
    <p v-else-if="cargando && !filas.length" class="estado" role="status">{{ buscando }}</p>
    <p v-else-if="!filas.length && vacio" class="estado" role="status">{{ vacio }}</p>
    <p v-else-if="pie" class="estado pie">{{ pie }}</p>
  </div>
</template>

<style scoped>
.picker {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(100% + 6px);
  z-index: 3;
  display: grid;
  border-radius: var(--r-card);
  background: var(--surface);
  box-shadow: var(--shadow-pop);
  overflow: hidden;
}
ul {
  margin: 0;
  padding: 4px;
  list-style: none;
  max-height: min(264px, 40dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}
li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 36px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  cursor: pointer;
  color: var(--text-3);
  touch-action: manipulation;
  user-select: none;
}
@media (pointer: coarse) {
  li { min-height: 44px; }
}
li.activo {
  background: var(--surface-2);
  color: var(--text);
}
.nombre {
  flex: none;
  max-width: 55%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  color: var(--text);
}
.detalle {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
  color: var(--text-4);
}
.marca {
  flex: none;
  margin-left: auto;
  padding: 1px 7px;
  border-radius: var(--r-pill);
  font-size: var(--t-2xs);
  color: var(--text-3);
  background: var(--surface-2);
}
li.activo .marca {
  background: var(--surface-hover);
}
.estado {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 10px 12px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.estado.pie {
  padding-top: 6px;
  border-top: 1px solid var(--line-2);
}
.estado.error {
  color: var(--danger);
}
</style>
