<script setup lang="ts">
import { computed, inject } from 'vue'
import { t } from '../i18n'
import { avance, claveDePlan, etiquetaAvance, PLAN_ULTIMOS, type EstadoPaso, type Plan } from '../lib/plan'

const props = defineProps<{ data: Plan }>()

const ultimos = inject(PLAN_ULTIMOS, null)
// Una versión vieja del mismo plan queda en una línea: lo vigente se ve arriba del chat y en su última tarjeta.
const vieja = computed(() => {
  const u = ultimos?.value.get(props.data.id)
  return !!u && u !== claveDePlan(props.data)
})
const av = computed(() => avance(props.data))
const MARCA: Record<EstadoPaso, string> = { pendiente: '', en_curso: '', hecho: '✓', falla: '✗', omitido: '–' }
</script>

<template>
  <p v-if="vieja" class="plan-viejo mono">{{ t('tarjetas.plan.viejo', { titulo: data.titulo || t('tarjetas.plan.planMin') }) }}</p>
  <aside v-else class="plan ui-card" :aria-label="t('tarjetas.plan.aria', { titulo: data.titulo || t('tarjetas.plan.sinTitulo'), avance: etiquetaAvance(av) })">
    <header class="top">
      <p class="titulo">{{ data.titulo || t('tarjetas.plan.plan') }}</p>
      <span class="cuenta" :class="{ falla: av.falla, listo: av.completo }">{{ etiquetaAvance(av) }}</span>
    </header>
    <ol class="pasos">
      <li v-for="(p, i) in data.pasos" :key="i" class="paso" :data-estado="p.estado">
        <span class="marca" aria-hidden="true">{{ MARCA[p.estado] }}</span>
        <span class="texto">{{ p.texto }}</span>
        <span class="sr">{{ t(`tarjetas.plan.estado.${p.estado}`) }}</span>
      </li>
    </ol>
  </aside>
</template>

<style scoped>
.plan {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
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
}
.cuenta {
  flex: none;
  font-size: var(--t-sm);
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.cuenta.falla { color: var(--st-blocked); }
.cuenta.listo { color: var(--st-done); }
.pasos {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.paso {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
  font-size: var(--t-md);
  color: var(--text-2, var(--text));
}
.marca {
  flex: none;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border-radius: var(--r-circulo);
  font-size: var(--t-xs);
  color: var(--text-4);
  box-shadow: var(--sombra-aro-2);
}
.texto {
  min-width: 0;
  overflow-wrap: anywhere;
}
.paso[data-estado='hecho'] .marca { color: var(--accent-ink); background: var(--st-done); box-shadow: none; }
.paso[data-estado='hecho'] .texto,
.paso[data-estado='omitido'] .texto { color: var(--text-3); }
.paso[data-estado='falla'] .marca { color: var(--st-blocked); background: var(--st-blocked-soft); box-shadow: none; }
.paso[data-estado='en_curso'] .marca { position: relative; background: var(--accent-fill); box-shadow: none; }
.paso[data-estado='en_curso'] .marca::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: inherit;
  border: 2px solid var(--accent-soft);
  animation: latir 1.6s var(--ease-in-out) infinite;
}
.paso[data-estado='en_curso'] .texto { color: var(--text); font-weight: 580; }
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.plan-viejo {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--text-4);
}
@keyframes latir {
  50% { opacity: 0.2; }
}
:root[data-motion='soft'] .paso[data-estado='en_curso'] .marca::after { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .paso[data-estado='en_curso'] .marca::after { animation: none; }
}
</style>
