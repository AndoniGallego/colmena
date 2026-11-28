<script setup lang="ts">
import { computed } from 'vue'
import { etiquetaDe } from '../state/atajosEstado'
import EmptyState from './EmptyState.vue'

const atajos = computed(() => [
  { que: 'Buscar una sesión', tecla: etiquetaDe('buscador') },
  { que: 'Cerrar paneles y hojas', tecla: 'Esc' },
])
</script>

<template>
  <div class="panel-vacio">
    <EmptyState icon="chat" title="Elegí una sesión">
      Tocá una fila del tablero para ver su chat acá.
      <template #action>
        <ul class="atajos" aria-label="Atajos">
          <li v-for="a in atajos" :key="a.que" class="atajo">
            <span>{{ a.que }}</span>
            <kbd>{{ a.tecla }}</kbd>
          </li>
        </ul>
      </template>
    </EmptyState>
  </div>
</template>

<style scoped>
.panel-vacio {
  height: 100%;
  min-height: 0;
  display: grid;
  place-items: center;
}
.atajos {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  display: grid;
  gap: 8px;
  min-width: 240px;
}
.atajo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
kbd {
  height: 20px;
  padding: 0 6px;
  display: inline-grid;
  place-items: center;
  border-radius: var(--r-xs);
  font: 600 10.5px/1 var(--font-mono);
  color: var(--text-3);
  background: var(--keycap);
  box-shadow: inset 0 0 0 1px var(--keycap-rim);
}
</style>
