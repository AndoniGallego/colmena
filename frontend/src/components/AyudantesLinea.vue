<script setup lang="ts">
import { computed, useId } from 'vue'
import { t as tr } from '../i18n'
import { claveMadre, resumenAyudantes, type NodoHija } from '../lib/arbolHijas'
import { alternarDesplegada, desplegadasGuardado } from '../state/ordenTablero'
import Icon from './Icon.vue'
import HijaRow from './HijaRow.vue'

const props = withDefaults(defineProps<{ nodos: NodoHija[]; clave: string; nivel?: number; vivas: ReadonlySet<string> }>(), { nivel: 1 })

const cuerpoId = `ayudantes-${useId()}`
const resumen = computed(() => resumenAyudantes(props.nodos))
const pregunta = computed(() => resumen.value.preguntan > 0)
const abierto = computed(() => desplegadasGuardado.value.includes(props.clave))
const texto = computed(() => {
  const r = resumen.value
  const partes = [tr('tablero.ayudantes.conteo', { n: r.total }, r.total)]
  if (r.preguntan) partes.push(tr('tablero.ayudantes.preguntan', { n: r.preguntan }, r.preguntan))
  else if (r.terminaron) partes.push(tr('tablero.ayudantes.terminaron', { n: r.terminaron }, r.terminaron))
  return partes.join(' · ')
})
</script>

<template>
  <div class="ayudantes" :data-nivel="nivel">
    <button
      type="button"
      class="ayudantes-linea hit"
      :class="{ pregunta }"
      :aria-expanded="abierto"
      :aria-controls="cuerpoId"
      @click="alternarDesplegada(clave, vivas)"
    >
      <Icon name="chevron" :size="12" class="chev" />
      <span class="ayudantes-texto">{{ texto }}</span>
    </button>
    <div :id="cuerpoId" class="ayudantes-cuerpo" :class="{ abierto }" :inert="!abierto || undefined" :aria-hidden="!abierto">
      <div class="ayudantes-lista">
        <HijaRow v-for="(n, i) in nodos" :key="n.agent.pane_id" :nodo="n" :indice="i">
          <!-- Autorreferencia por nombre de archivo: sin importar HijaRow ↔ AyudantesLinea en ciclo. -->
          <AyudantesLinea v-if="n.hijas.length" :nodos="n.hijas" :clave="claveMadre(n.agent)" :nivel="nivel + 1" :vivas="vivas" />
        </HijaRow>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* El borde de la línea arranca donde arranca el contenido de la fila madre (.head de AgentRow / .hija-abrir). */
.ayudantes {
  min-width: 0;
  margin-left: 12px;
}
.ayudantes:not([data-nivel='1']) {
  margin-left: 8px;
}
.ayudantes-linea {
  display: flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  max-width: 100%;
  min-height: 44px;
  padding: 0 10px;
  border: none;
  border-radius: var(--r-md);
  background: transparent;
  box-shadow: none;
  color: var(--text-3);
  font-size: var(--t-sm);
  font-weight: 560;
  font-variant-numeric: tabular-nums;
  line-height: 1.3;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: color var(--dur-2) var(--ease-out), background-color var(--dur-2) var(--ease-out), box-shadow var(--dur-2) var(--ease-out), scale 0.15s ease-out;
}
.ayudantes-linea.pregunta {
  color: var(--st-blocked);
  background-color: var(--st-blocked-soft);
  box-shadow: var(--sombra-aro-bloqueado);
}
.ayudantes-linea:active {
  scale: var(--press-scale);
}
.ayudantes-linea:focus-visible {
  outline: 1.5px solid var(--accent-line);
  outline-offset: -1.5px;
}
@media (hover: hover) and (pointer: fine) {
  .ayudantes-linea:hover {
    color: var(--text-2);
    background-color: var(--surface-hover);
  }
  .ayudantes-linea.pregunta:hover {
    color: var(--st-blocked);
    background-color: var(--st-blocked-soft);
  }
}
.ayudantes-texto {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chev {
  flex: none;
  transition: transform var(--dur-2) var(--ease-out);
}
.ayudantes-linea[aria-expanded='true'] .chev {
  transform: rotate(90deg);
}

.ayudantes-cuerpo {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--dur-2) var(--ease-out);
}
.ayudantes-cuerpo.abierto {
  grid-template-rows: 1fr;
}
.ayudantes-lista {
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  margin-left: 3px;
  padding-left: 8px;
  border-left: 1px solid var(--line-2);
}
.ayudantes-lista > .hija {
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity var(--dur-2) var(--ease-out), transform var(--dur-2) var(--ease-out);
}
.ayudantes-cuerpo.abierto > .ayudantes-lista > .hija {
  opacity: 1;
  transform: none;
  transition-delay: min(calc(var(--i) * 30ms), 120ms);
}

@media (prefers-reduced-motion: reduce) {
  .ayudantes-linea,
  .ayudantes-cuerpo,
  .ayudantes-lista > .hija,
  .chev {
    transition: none;
  }
}
:root[data-motion='soft'] .ayudantes-linea,
:root[data-motion='soft'] .ayudantes-cuerpo,
:root[data-motion='soft'] .ayudantes-lista > .hija,
:root[data-motion='soft'] .chev {
  transition: none;
}
</style>
