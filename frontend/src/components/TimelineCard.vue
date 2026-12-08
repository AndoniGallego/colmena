<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import type { EstadoHito, Timeline } from '../lib/timeline'

const props = defineProps<{ data: Timeline }>()

const hechos = computed(() => props.data.hitos.filter((h) => h.estado === 'hecho').length)
const avance = computed(() => `${hechos.value}/${props.data.hitos.length}`)
const titulo = computed(() => props.data.titulo || t('tarjetas.timeline.timeline'))
const MARCA: Record<EstadoHito, string> = { hecho: '✓', en_curso: '', pendiente: '' }
</script>

<template>
  <section class="timeline ui-card" :aria-label="t('tarjetas.timeline.aria', { titulo, avance })">
    <header class="top">
      <p class="titulo">{{ titulo }}</p>
      <span class="cuenta">{{ avance }}</span>
    </header>
    <ol class="hitos">
      <li v-for="(h, i) in data.hitos" :key="i" class="hito" :data-estado="h.estado">
        <span class="marca" aria-hidden="true">{{ MARCA[h.estado] }}</span>
        <div class="cuerpo">
          <span v-if="h.fecha" class="fecha mono">{{ h.fecha }}</span>
          <span class="texto">{{ h.texto }}</span>
          <span v-if="h.detalle" class="detalle">{{ h.detalle }}</span>
          <span class="sr">{{ t(`tarjetas.timeline.estado.${h.estado}`) }}</span>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.timeline {
  display: grid;
  gap: 10px;
  padding: 10px 12px 12px;
  min-width: 0;
  background: var(--surface-2);
}
.top {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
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
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.hitos {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.hito {
  position: relative;
  display: flex;
  gap: 10px;
  min-width: 0;
  padding-bottom: 12px;
}
.hito:last-child {
  padding-bottom: 0;
}
/* La línea que une los hitos: va del centro de una marca a la siguiente. */
.hito:not(:last-child)::before {
  content: '';
  position: absolute;
  left: 8px;
  top: 20px;
  bottom: 0;
  width: 2px;
  border-radius: var(--r-2);
  background: var(--line-2);
}
.hito[data-estado='hecho']:not(:last-child)::before {
  background: color-mix(in srgb, var(--st-done) 45%, transparent);
}
.marca {
  flex: none;
  position: relative;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border-radius: var(--r-circulo);
  font-size: var(--t-xs);
  color: var(--text-2);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
}
.hito[data-estado='hecho'] .marca {
  color: var(--accent-ink);
  background: var(--st-done);
  box-shadow: none;
}
.hito[data-estado='en_curso'] .marca {
  background: var(--accent-fill);
  outline: 3px solid var(--accent-soft);
}
.cuerpo {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.fecha {
  font-size: var(--t-xs);
  color: var(--text-2);
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}
.texto,
.detalle {
  min-width: 0;
  overflow-wrap: anywhere;
}
.texto {
  font-size: var(--t-md);
}
.hito[data-estado='en_curso'] .texto {
  font-weight: 580;
}
.hito[data-estado='pendiente'] .texto {
  color: var(--text-2);
}
.detalle {
  font-size: var(--t-sm);
  color: var(--text-2);
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
