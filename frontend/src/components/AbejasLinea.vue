<script setup lang="ts">
import { computed, useId } from 'vue'
import type { Agent } from '../api/types'
import { t as tr } from '../i18n'
import { abejasDeReina, resumenAbejas, textoAbejas, volvieronBien } from '../lib/abejas'
import type { NodoHija } from '../lib/arbolHijas'
import { alternarDesplegada, desplegadasGuardado } from '../state/ordenTablero'
import AbejaFila from './AbejaFila.vue'
import Icon from './Icon.vue'
import PuntosAbejas from './PuntosAbejas.vue'

/** Afuera: debajo de la reina, una línea con un punto por abeja; al tocarla, todas las abejas planas. */
const props = defineProps<{ reina: Agent; nodos: readonly NodoHija[]; clave: string; vivas: ReadonlySet<string> }>()

const listaId = `abejas-${useId()}`
const abejas = computed(() => abejasDeReina(props.reina, props.nodos))
const resumen = computed(() => resumenAbejas(abejas.value))
const texto = computed(() => textoAbejas(abejas.value))
const fase = computed(() => (resumen.value.necesitan ? 'necesita' : resumen.value.trabajando ? 'trabajando' : volvieronBien(abejas.value) ? 'volvio' : 'quieta'))
const abierto = computed(() => desplegadasGuardado.value.includes(props.clave))
</script>

<template>
  <div v-if="abejas.length" class="abejas" :aria-label="tr('tablero.abejas.aria', { titulo: reina.title || tr('tablero.abejas.reina') })" role="group">
    <button
      type="button"
      class="linea hit"
      :data-f="fase"
      :aria-expanded="abierto"
      :aria-controls="listaId"
      @click="alternarDesplegada(clave, vivas)"
    >
      <PuntosAbejas :abejas="abejas" />
      <span class="txt">{{ texto }}</span>
      <Icon name="chevron" :size="12" class="chev" />
    </button>
    <div :id="listaId" class="plana" :class="{ abierto }" :inert="!abierto || undefined" :aria-hidden="!abierto">
      <ul class="lista">
        <AbejaFila v-for="(a, i) in abejas" :key="a.id" :abeja="a" :indice="i" />
      </ul>
    </div>
  </div>
</template>

<style scoped>
/* El borde de la línea arranca donde arranca el contenido de la fila de la reina (.head de AgentRow). */
.abejas {
  min-width: 0;
  margin-left: 12px;
}
.linea {
  display: flex;
  align-items: center;
  gap: 10px;
  width: fit-content;
  max-width: 100%;
  min-height: 44px;
  padding: 0 10px;
  border: none;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-2);
  font-size: var(--t-sm);
  font-weight: 560;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: color var(--dur-2) var(--mov-entra), background-color var(--dur-2) var(--mov-entra), scale 0.15s ease-out;
}
.linea[data-f='necesita'] .txt { color: var(--st-blocked); }
.linea[data-f='volvio'] .txt { color: var(--st-done); }
.linea:active {
  scale: var(--press-scale);
}
.linea:focus-visible {
  outline: 1.5px solid var(--accent-line);
  outline-offset: -1.5px;
}
@media (hover: hover) and (pointer: fine) {
  .linea:hover {
    background-color: var(--surface-hover);
  }
}
.txt {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chev {
  flex: none;
  color: var(--text-4);
  transition: transform var(--dur-3) var(--mov-entra);
}
.linea[aria-expanded='true'] .chev {
  transform: rotate(90deg);
}

.plana {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--dur-2) var(--mov-entra);
}
.plana.abierto {
  grid-template-rows: 1fr;
}
.lista {
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  margin: 0 0 0 10px;
  padding: 0 0 0 12px;
  border-left: 1px solid var(--line-2);
}
.lista > .reng {
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity var(--dur-2) var(--mov-entra), transform var(--dur-2) var(--mov-entra);
}
.plana.abierto > .lista > .reng {
  opacity: 1;
  transform: none;
  transition-delay: min(calc(var(--i) * 30ms), 120ms);
}
.plana.abierto > .lista > .reng[data-e='volvio'],
.plana.abierto > .lista > .reng[data-e='quieta'] {
  opacity: 0.62;
}

@media (prefers-reduced-motion: reduce) {
  .linea,
  .plana,
  .lista > .reng,
  .chev {
    transition: none;
  }
}
:root[data-motion='soft'] .linea,
:root[data-motion='soft'] .plana,
:root[data-motion='soft'] .lista > .reng,
:root[data-motion='soft'] .chev {
  transition: none;
}
</style>
