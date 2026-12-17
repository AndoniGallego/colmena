<script setup lang="ts">
import { computed } from 'vue'
import { t as tr } from '../i18n'
import type { Abeja } from '../lib/abejas'
import { plainPreview } from '../lib/preview'
import { openClose } from '../state/cerrar'
import { openSessionChat } from '../state/session'
import Icon from './Icon.vue'
import PuntoAbeja from './PuntoAbeja.vue'

/** Una abeja en la lista plana: punto, nombre, detalles chicos (sesión, IA), su estado, qué hace y quién la lanzó. */
const props = defineProps<{ abeja: Abeja; indice: number }>()

const sid = computed(() => props.abeja.nodo?.agent.session_id ?? null)
const paso = computed(() => plainPreview(props.abeja.paso))
const estadoTexto = computed(() => tr(`tablero.abejas.estado.${props.abeja.estado}`))
const cerrable = computed(() => props.abeja.tipo === 'sesion' && props.abeja.estado === 'volvio' && !!props.abeja.nodo)

function abrir() {
  if (sid.value) openSessionChat(sid.value)
}

function cerrar() {
  const n = props.abeja.nodo
  if (!n) return
  const nombre = n.tabLabel || props.abeja.nombre
  const wsNombre = n.wsLabel || tr('tablero.card.workspaceN', { n: n.wsNumber })
  openClose({ tipo: 'tab', targetId: n.tabId, label: nombre, tabCount: 1, origen: 'manual', destino: `${wsNombre} / ${nombre}`, porQue: '' })
}
</script>

<template>
  <li class="reng" :data-e="abeja.estado" :data-pane="abeja.nodo?.agent.pane_id" :style="{ '--i': indice }">
    <component
      :is="sid ? 'button' : 'div'"
      :type="sid ? 'button' : undefined"
      class="reng-cuerpo"
      :class="{ hit: !!sid }"
      :title="sid ? tr('tablero.abejas.abrir', { titulo: abeja.nombre }) : undefined"
      @click="abrir"
    >
      <span class="marca"><PuntoAbeja :estado="abeja.estado" :sesion="abeja.tipo === 'sesion'" :demora="(indice * 0.37) % 2.6" /></span>
      <span class="texto">
        <span class="r1">
          <span class="nom">{{ abeja.nombre }}</span>
          <span v-if="abeja.tipo === 'sesion'" class="det">{{ tr('tablero.abejas.sesion') }}</span>
          <span v-if="abeja.ia" class="det">{{ abeja.ia }}</span>
          <span class="est">{{ estadoTexto }}</span>
        </span>
        <span v-if="paso" class="paso">{{ paso }}</span>
        <span v-if="abeja.origen" class="origen">{{ abeja.origen }}</span>
      </span>
    </component>
    <button v-if="cerrable" type="button" class="cerrar hit" :aria-label="tr('tablero.abejas.cerrar', { titulo: abeja.nombre })" @click="cerrar">
      <Icon name="close" :size="13" />
    </button>
  </li>
</template>

<style scoped>
.reng {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  list-style: none;
  transition: opacity var(--dur-3) var(--mov-entra);
}
.reng + .reng {
  border-top: 1px solid var(--line);
}
.reng[data-e='volvio'],
.reng[data-e='quieta'] {
  opacity: 0.62;
}
.reng-cuerpo {
  flex: 1 1 auto;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  min-height: 44px;
  padding: 8px 6px;
  border: none;
  border-radius: var(--r-md);
  background: transparent;
  color: var(--text);
  font: inherit;
  text-align: left;
  user-select: none;
  touch-action: manipulation;
  transition: background-color var(--dur-1) var(--mov-entra), scale 0.15s ease-out;
}
button.reng-cuerpo {
  cursor: pointer;
}
button.reng-cuerpo:active {
  scale: var(--press-scale);
}
.reng-cuerpo:focus-visible,
.cerrar:focus-visible {
  outline: 1.5px solid var(--accent-line);
  outline-offset: -1.5px;
}
.marca {
  flex: none;
  width: 14px;
  height: 20px;
  display: grid;
  place-items: center;
}
.texto {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.r1 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.nom {
  flex: 1;
  min-width: 0;
  font-size: var(--t-sm);
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.det,
.est {
  flex: none;
  font-size: var(--t-xs);
  color: var(--text-4);
}
.est {
  font-weight: 600;
}
.reng[data-e='trabajando'] .est { color: var(--st-working); }
.reng[data-e='necesita'] .est { color: var(--st-blocked); }
.reng[data-e='trabada'] .est,
.reng[data-e='fallo'] .est,
.reng[data-e='fallo'] .paso { color: var(--danger); }
.reng[data-e='volvio'] .est { color: var(--st-done); }
.paso {
  margin-top: 1px;
  font-size: var(--t-sm);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.origen {
  margin-top: 1px;
  font-size: var(--t-xs);
  color: var(--text-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cerrar {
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
  transition: color var(--dur-1) var(--mov-entra), background-color var(--dur-1) var(--mov-entra), scale 0.15s ease-out;
}
.cerrar:active {
  scale: var(--press-scale);
}
@media (hover: hover) and (pointer: fine) {
  button.reng-cuerpo:hover {
    background-color: var(--surface-hover);
  }
  .cerrar:hover {
    color: var(--danger);
    background-color: var(--surface-hover);
  }
}
@media (prefers-reduced-motion: reduce) {
  .reng,
  .reng-cuerpo,
  .cerrar { transition: none; }
}
:root[data-motion='soft'] .reng,
:root[data-motion='soft'] .reng-cuerpo,
:root[data-motion='soft'] .cerrar { transition: none; }
</style>
