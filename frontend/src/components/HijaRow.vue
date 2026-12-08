<script setup lang="ts">
import { computed } from 'vue'
import { t as tr } from '../i18n'
import { hijaTerminada, type NodoHija } from '../lib/arbolHijas'
import { tituloTarjeta } from '../lib/cardTitle'
import { ESTADOS, estadoDeFila } from '../lib/estadoVisual'
import { plainPreview } from '../lib/preview'
import { openClose } from '../state/cerrar'
import { openSessionChat } from '../state/session'
import Icon from './Icon.vue'

const props = defineProps<{ nodo: NodoHija; indice: number }>()

const estado = computed(() => estadoDeFila(props.nodo.agent))
const terminada = computed(() => hijaTerminada(props.nodo.agent))
const pregunta = computed(() => estado.value === 'pregunta' || estado.value === 'blocked')
const titulo = computed(() => tituloTarjeta(props.nodo.agent.title, props.nodo.agent.doing, props.nodo.tabLabel))
const linea = computed(() => plainPreview(pregunta.value ? props.nodo.agent.pending : props.nodo.agent.doing))

function abrir() {
  if (props.nodo.agent.session_id) openSessionChat(props.nodo.agent.session_id)
}

function cerrar() {
  const n = props.nodo
  const nombre = n.tabLabel || titulo.value
  const wsNombre = n.wsLabel || tr('tablero.card.workspaceN', { n: n.wsNumber })
  openClose({ tipo: 'tab', targetId: n.tabId, label: nombre, tabCount: 1, origen: 'manual', destino: `${wsNombre} / ${nombre}`, porQue: '' })
}
</script>

<template>
  <div class="hija" :class="{ terminada }" :data-pane="nodo.agent.pane_id" :style="{ '--i': indice }">
    <div class="hija-fila">
      <component
        :is="nodo.agent.session_id ? 'button' : 'div'"
        :type="nodo.agent.session_id ? 'button' : undefined"
        class="hija-abrir"
        :class="{ hit: !!nodo.agent.session_id }"
        :aria-label="nodo.agent.session_id ? tr('tablero.ayudantes.abrir', { titulo }) : undefined"
        @click="abrir"
      >
        <span class="hija-punto" :data-tono="terminada ? 'done' : ESTADOS[estado].tono"><Icon v-if="terminada" name="check" :size="10" /></span>
        <span class="hija-titulo">{{ titulo }}</span>
        <span v-if="linea" class="hija-linea">{{ linea }}</span>
      </component>
      <button v-if="terminada" type="button" class="hija-cerrar hit" :aria-label="tr('tablero.ayudantes.cerrar', { titulo })" @click="cerrar">
        <Icon name="close" :size="13" />
      </button>
    </div>
    <slot />
  </div>
</template>

<style scoped>
.hija {
  min-width: 0;
}
.hija-fila {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}
.hija-abrir {
  flex: 1 1 auto;
  display: grid;
  grid-template-columns: 8px minmax(0, 1fr);
  column-gap: 8px;
  align-items: center;
  min-width: 0;
  min-height: 44px;
  padding: 5px 8px;
  border: none;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  user-select: none;
  touch-action: manipulation;
  transition: background-color var(--dur-1) var(--ease-out), opacity var(--dur-2) var(--ease-out), scale 0.15s ease-out;
}
button.hija-abrir {
  cursor: pointer;
}
button.hija-abrir:active {
  scale: var(--press-scale);
}
.hija-abrir:focus-visible,
.hija-cerrar:focus-visible {
  outline: 1.5px solid var(--accent-line);
  outline-offset: -1.5px;
}
.hija-punto {
  --c: var(--st-idle);
  display: grid;
  place-items: center;
  width: 8px;
  height: 8px;
  border-radius: var(--r-circulo);
  background: var(--c);
}
.hija-punto[data-tono='working'] { --c: var(--st-working); }
.hija-punto[data-tono='fondo'] { --c: var(--st-fondo); }
.hija-punto[data-tono='blocked'] { --c: var(--st-blocked); }
.hija-punto[data-tono='done'] { --c: var(--st-done); }
.hija-punto[data-tono='unknown'] { --c: var(--st-unknown); }
.terminada .hija-punto {
  background: transparent;
  color: var(--c);
}
.hija-titulo,
.hija-linea {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hija-titulo {
  font-size: var(--t-md);
  font-weight: 560;
  line-height: 1.35;
}
.hija-linea {
  grid-column: 2;
  font-size: var(--t-sm);
  line-height: 1.35;
  color: var(--text-3);
}
.terminada .hija-abrir {
  opacity: 0.55;
}
.hija-cerrar {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: none;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  user-select: none;
  touch-action: manipulation;
  transition: color var(--dur-1) var(--ease-out), background-color var(--dur-1) var(--ease-out), scale 0.15s ease-out;
}
.hija-cerrar:active {
  scale: var(--press-scale);
}
@media (hover: hover) and (pointer: fine) {
  button.hija-abrir:hover {
    background-color: var(--surface-hover);
  }
  .hija-cerrar:hover {
    color: var(--danger);
    background-color: var(--surface-hover);
  }
}
@media (prefers-reduced-motion: reduce) {
  .hija-abrir,
  .hija-cerrar {
    transition: none;
  }
}
:root[data-motion='soft'] .hija-abrir,
:root[data-motion='soft'] .hija-cerrar {
  transition: none;
}
</style>
