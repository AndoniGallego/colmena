<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import { abrirPedidoPestana, descartarResuelto, pedidosDeSesion, pedidosPestana, rechazarPedidoPestana, resueltosDeSesion } from '../state/pedidosPestana'
import { irAPane } from '../state/irAPane'
import { boardState } from '../state/app'
import { resueltoSigueVivo } from '../lib/pedidosPestana'
import PedidoPestanaCard from './PedidoPestanaCard.vue'

const props = defineProps<{ sessionId: string }>()
const pedidos = computed(() => pedidosDeSesion(props.sessionId))
const VENTANA_S = 24 * 3600
// Las últimas 3 de las últimas 24 h, con el más viejo arriba como las tarjetas pendientes. Una «Lanzada ✓» se va
// sola cuando su sesión deja de estar en el tablero.
const resueltos = computed(() => {
  const ahora = Date.now() / 1000
  const board = boardState.value.board
  return resueltosDeSesion(props.sessionId)
    .filter((r) => r.ts > ahora - VENTANA_S && resueltoSigueVivo(r, board, ahora))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 3)
    .reverse()
})
function irA(pane: string) {
  try {
    irAPane(pane)
  } catch {
    /* la sesión puede haberse cerrado */
  }
}
</script>

<template>
  <TransitionGroup tag="div" name="ped" class="pedidos-chat" :class="{ vacio: !pedidos.length && !resueltos.length }" role="region" :aria-label="t('tarjetas.pedidosChat.aria')">
    <PedidoPestanaCard
      v-for="p in pedidos"
      :key="p.id"
      class="ped-item"
      :pedido="p"
      :busy="!!pedidosPestana.porId[p.id]?.enviando"
      :error="pedidosPestana.porId[p.id]?.error"
      :vista="pedidosPestana.porId[p.id]?.vista"
      @abrir="abrirPedidoPestana"
      @rechazar="rechazarPedidoPestana"
    />
    <div v-for="r in resueltos" :key="'r-' + r.id" class="resuelto" :data-estado="r.estado">
      <span class="res-estado">{{ r.estado === 'rechazada' ? t('tarjetas.pedidosChat.rechazada') : r.sin_pegar ? t('compartido.pedidosEstado.sinPegar') : t('tarjetas.pedidosChat.lanzada') }}</span>
      <span class="res-nombre">{{ r.titulo }}</span>
      <button v-if="r.pane_id" class="res-ir" type="button" @click="irA(r.pane_id)">{{ t('tarjetas.pedidosChat.irASesion') }}</button>
      <button class="res-quitar" type="button" :aria-label="t('tarjetas.pedidosChat.quitar')" @click="descartarResuelto(r.id)">×</button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.pedidos-chat {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 6px;
  min-width: 0;
}
.pedidos-chat.vacio:not(:has(.ped-leave-active)) {
  display: none;
}
.resuelto {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  min-width: 0;
  padding: 0 8px;
  font-size: var(--t-sm, var(--t-xs));
  color: var(--text-4);
  animation: res-entra 180ms ease-out;
}
.resuelto[data-estado='lanzada'] .res-estado {
  color: var(--ok, var(--text-2));
}
.res-estado {
  flex: none;
  font-weight: 600;
}
.res-nombre {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.res-ir {
  flex: none;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
.res-quitar {
  flex: none;
  min-width: 28px;
  min-height: 28px;
  border: 0;
  border-radius: var(--r-sm);
  background: transparent;
  color: var(--text-4);
  font: inherit;
  cursor: pointer;
  touch-action: manipulation;
}
.res-quitar:active {
  color: var(--text-2);
}
.res-quitar:focus-visible {
  outline: 2px solid var(--accent, var(--text-2));
  outline-offset: 2px;
}
.res-ir:active {
  background: var(--surface-2);
}
.res-ir:focus-visible {
  outline: 2px solid var(--accent, var(--text-2));
  outline-offset: 2px;
}
@media (pointer: coarse) {
  .resuelto,
  .res-ir,
  .res-quitar {
    min-height: 44px;
  }
  .res-quitar {
    min-width: 44px;
  }
}
@media (hover: hover) and (pointer: fine) {
  .res-quitar:hover {
    color: var(--text-2);
    background: var(--surface-2);
  }
  .res-ir:hover {
    background: var(--surface-2);
  }
}
@keyframes res-entra {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .resuelto {
    animation: none;
  }
}
.ped-item {
  max-width: 100%;
  min-width: 0;
}
.ped-enter-active,
.ped-leave-active {
  transition: opacity 180ms ease-out, transform 180ms ease-out;
}
.ped-enter-from,
.ped-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
@media (prefers-reduced-motion: reduce) {
  .ped-enter-from,
  .ped-leave-to {
    transform: none;
  }
}
</style>
