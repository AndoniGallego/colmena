<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'
import { t } from '../i18n'

const props = defineProps<{ id: string; archivos: string[]; activo: number; cargando: boolean; recortado: boolean; error: string | null }>()
const emit = defineEmits<{ elegir: [ruta: string]; marcar: [i: number] }>()

const lista = ref<HTMLElement | null>(null)

const nombre = (ruta: string) => ruta.slice(ruta.lastIndexOf('/') + 1)
const carpeta = (ruta: string) => (ruta.includes('/') ? ruta.slice(0, ruta.lastIndexOf('/')) : '')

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
    <ul v-if="archivos.length" :id="id" ref="lista" role="listbox" :aria-label="t('chat.composer.archivos')">
      <li
        v-for="(ruta, i) in archivos"
        :id="`${id}-${i}`"
        :key="ruta"
        :data-i="i"
        role="option"
        :aria-selected="i === activo ? 'true' : 'false'"
        :class="{ activo: i === activo }"
        @mousedown.prevent
        @mousemove="i !== activo && emit('marcar', i)"
        @click="emit('elegir', ruta)"
      >
        <Icon name="doc" :size="14" />
        <span class="nombre">{{ nombre(ruta) }}</span>
        <span v-if="carpeta(ruta)" class="carpeta">{{ carpeta(ruta) }}</span>
      </li>
    </ul>
    <p v-if="error" class="estado error" role="alert"><Icon name="warn" :size="12" /> {{ error }}</p>
    <p v-else-if="cargando && !archivos.length" class="estado" role="status">{{ t('chat.composer.archivosBuscando') }}</p>
    <p v-else-if="!archivos.length" class="estado" role="status">{{ t('chat.composer.archivosVacio') }}</p>
    <p v-else-if="recortado" class="estado pie">{{ t('chat.composer.archivosRecortado') }}</p>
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
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--t-sm);
  color: var(--text);
}
.carpeta {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-sm);
  color: var(--text-4);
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
