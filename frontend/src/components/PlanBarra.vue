<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import { avance, etiquetaAvance, type Plan } from '../lib/plan'

/** El plan vigente de la sesión, fijo arriba del chat: "3/5" y el paso en curso; tocá para ver todos. */
const props = defineProps<{ vigentes: Plan[] }>()
const abierto = ref(false)

const plan = computed(() => props.vigentes[props.vigentes.length - 1] ?? null)
const av = computed(() => (plan.value ? avance(plan.value) : null))
const actual = computed(() => (plan.value && av.value && av.value.actual >= 0 ? plan.value.pasos[av.value.actual].texto : ''))
</script>

<template>
  <section v-if="plan && av" class="barra" :class="{ falla: av.falla }" :aria-label="t('tarjetas.plan.barraAria')">
    <button type="button" class="cab" :aria-expanded="abierto" @click="abierto = !abierto">
      <span class="cuenta">{{ etiquetaAvance(av) }}</span>
      <span class="prog" aria-hidden="true"><i :style="{ transform: `scaleX(${av.total ? av.hechos / av.total : 0})` }" /></span>
      <span class="actual">{{ actual || plan.titulo || t('tarjetas.plan.plan') }}</span>
    </button>
    <ol v-if="abierto" class="lista">
      <li v-for="(p, i) in plan.pasos" :key="i" :data-estado="p.estado">{{ p.texto }}</li>
    </ol>
  </section>
</template>

<style scoped>
.barra {
  min-width: 0;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
}
.barra.falla {
  background: color-mix(in srgb, var(--st-blocked-soft) 60%, var(--surface-2));
}
.cab {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  text-align: left;
  touch-action: manipulation;
}
.cab:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.cuenta {
  flex: none;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.prog {
  flex: none;
  width: 56px;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--line-2);
  overflow: hidden;
}
.prog i {
  display: block;
  height: 100%;
  background: var(--accent-marca);
  transform-origin: left;
  transition: transform 0.45s var(--spring);
}
.actual {
  flex: 1;
  min-width: 0;
  font-size: var(--t-md);
  color: var(--text-2, var(--text));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lista {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0 12px 10px 34px;
  font-size: var(--t-md);
  max-height: 40dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.lista li[data-estado='hecho'],
.lista li[data-estado='omitido'] { color: var(--text-3); text-decoration: line-through; }
.lista li[data-estado='en_curso'] { color: var(--text); font-weight: 580; }
.lista li[data-estado='falla'] { color: var(--st-blocked); }
</style>
