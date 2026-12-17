<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import type { Subagente } from '../api/types'
import { abejasDeSubagentes, resumenAbejas, textoAbejas, type Abeja } from '../lib/abejas'
import { latest, stepOf, VISIBLE_MAX } from '../lib/subagentes'
import Icon from './Icon.vue'
import AbejaFila from './AbejaFila.vue'
import PuntosAbejas from './PuntosAbejas.vue'
import { t } from '../i18n'

/** Las abejas de esta sesión (subagentes y lo demás que lanzó), como puntos arriba del input; al tocar, la lista plana. */
/** `conteo`: las abejas de la reina como las cuenta el tablero (`abejasDeReina`); con eso el chat y el tablero dicen el mismo número. */
const props = withDefaults(defineProps<{ items: Subagente[]; extra?: readonly Abeja[]; conteo?: readonly Abeja[] }>(), { extra: () => [], conteo: undefined })

const open = ref(false)
const all = ref(false)
const listId = `subs-${useId()}`
const abejas = computed<Abeja[]>(() => [...abejasDeSubagentes(props.items), ...props.extra])
const rows = computed(() => (all.value ? abejas.value : abejas.value.slice(0, VISIBLE_MAX)))
const extraN = computed(() => abejas.value.length - rows.value.length)
const paraContar = computed<readonly Abeja[]>(() => (props.conteo?.length ? props.conteo : abejas.value))
const resumen = computed(() => resumenAbejas(paraContar.value))
const live = computed(() => resumen.value.trabajando > 0)
const now = computed(() => {
  const a = latest(props.items)
  if (a && a.estado === 'trabajando') return stepOf(a)
  const otra = props.extra.find((x) => x.estado === 'trabajando' && x.paso)
  return otra ? `${otra.nombre}: ${otra.paso}` : a ? stepOf(a) : ''
})
</script>

<template>
  <Transition name="subs">
    <section v-if="abejas.length" class="subs" :class="{ live, open }" :aria-label="t('chat.subs.aria')" @keydown.esc="open = false">
      <div class="drawer" :inert="!open">
        <div class="clip">
          <ul :id="listId" class="list" data-noswipe>
            <li class="cab"><b>{{ t('tablero.abejas.reina') }}</b> · {{ t('chat.subs.estaSesion') }} · {{ t('tablero.abejas.lanzo', { n: resumen.total }, resumen.total) }}</li>
            <AbejaFila v-for="(a, i) in rows" :key="a.id" :abeja="a" :indice="i" />
            <li v-if="extraN > 0 || all" class="more">
              <button type="button" class="hit" @click="all = !all">{{ all ? t('chat.subs.verMenos') : t('chat.subs.verTodos', { n: abejas.length }) }}</button>
            </li>
          </ul>
        </div>
      </div>
      <button type="button" class="bar" :aria-expanded="open" :aria-controls="listId" @click="open = !open">
        <PuntosAbejas :abejas="paraContar" />
        <span class="count">{{ textoAbejas(paraContar) }}</span>
        <Transition name="step" mode="out-in">
          <span v-if="now && !open" :key="now" class="now">{{ now }}</span>
        </Transition>
        <Icon class="chev" name="chevron" :size="13" />
      </button>
    </section>
  </Transition>
</template>

<style scoped>
.subs {
  margin: 0 0 6px;
  border-radius: var(--r-card);
  background: var(--surface);
  border: 1px solid var(--line-2);
  overflow: hidden;
  transition: box-shadow 0.35s var(--ease-out);
}
.subs.open {
  box-shadow: 0 14px 34px -24px rgba(0, 0, 0, 0.45);
}

/* El cajón se abre hacia arriba: va antes de la barra y crece de 0fr a 1fr. */
.drawer {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 0.38s var(--ease-out);
}
.open .drawer {
  grid-template-rows: 1fr;
}
.clip {
  min-height: 0;
  overflow: hidden;
}
.list {
  list-style: none;
  margin: 0;
  padding: 6px 12px 4px;
  max-height: min(36dvh, 300px);
  overflow-y: auto;
  overscroll-behavior: contain;
  opacity: 0;
  translate: 0 6px;
  transition: opacity 0.2s, translate 0.38s var(--ease-out);
}
.open .list {
  opacity: 1;
  translate: 0 0;
  transition-delay: 0.06s;
}

.bar {
  width: 100%;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  text-align: left;
  color: var(--text-3);
  user-select: none;
  touch-action: manipulation;
  transition: background-color var(--dur-2);
}
@media (hover: hover) and (pointer: fine) {
  .bar:hover {
    background: var(--surface-hover);
  }
}
.open .bar {
  border-top: 1px solid var(--line);
}
.subs {
  container-type: inline-size;
}
.count {
  flex: none;
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text-2);
}
.live .count {
  color: var(--text);
}
.now {
  flex: 1;
  min-width: 0;
  font-size: var(--t-md);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@container (max-width: 440px) {
  .now { display: none; }
  .count { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.now::before {
  content: '·';
  margin-right: 8px;
  color: var(--text-4);
}
.chev {
  flex: none;
  margin-left: auto;
  color: var(--text-4);
  rotate: -90deg;
  transition: rotate 0.35s var(--spring);
}
.open .chev {
  rotate: 90deg;
}


.cab {
  padding: 8px 0;
  font-size: var(--t-sm);
  color: var(--text-3);
  border-bottom: 1px solid var(--line);
}
.cab b {
  color: var(--text);
  font-weight: 650;
}
.more {
  padding: 4px 0 4px 30px;
  border-top: 1px solid var(--line);
}
.more button {
  min-height: 44px;
  touch-action: manipulation;
  font-size: var(--t-sm);
  color: var(--text-2);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.subs-enter-active {
  transition: opacity 0.3s, transform 0.5s var(--spring);
}
.subs-leave-active {
  transition: opacity 0.2s, transform 0.25s var(--ease-out);
}
.subs-enter-from {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}
.subs-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
.step-enter-active {
  transition: opacity 0.25s, translate 0.3s var(--ease-out);
}
.step-leave-active {
  transition: opacity 0.12s;
}
.step-enter-from {
  opacity: 0;
  translate: 0 4px;
}
.step-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .subs, .drawer, .list, .bar, .chev,
  .subs-enter-active, .subs-leave-active, .step-enter-active, .step-leave-active { transition: none; }
}
:root[data-motion='soft'] .subs,
:root[data-motion='soft'] .drawer,
:root[data-motion='soft'] .list,
:root[data-motion='soft'] .bar,
:root[data-motion='soft'] .chev,
:root[data-motion='soft'] .subs-enter-active,
:root[data-motion='soft'] .subs-leave-active,
:root[data-motion='soft'] .step-enter-active,
:root[data-motion='soft'] .step-leave-active { transition: none; }
</style>
