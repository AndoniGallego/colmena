<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../i18n'
import type { ItemCentro, TipoCentro } from '../lib/centroActividad'
import { horaDeAviso } from '../lib/avisos'
import { haptic } from '../motion'
import { abrirItemCentro, informativos, necesitanAndo, permisoAprobable, permitirDesdeCentro } from '../state/centroActividad'
import { descartarResumenFoco, foco, horaFoco, textoResumenFoco } from '../state/foco'
import { abrirPedidoPestana, pedidoPestanaPorId, pedidosPestana, rechazarPedidoPestana } from '../state/pedidosPestana'
import Icon from './Icon.vue'
import PedidoPestanaCard from './PedidoPestanaCard.vue'

/** «Ahora» del centro de actividad: lo que te necesita arriba, por urgencia, y lo informativo debajo. */
const emit = defineEmits<{ cerrar: [] }>()

type IconName = InstanceType<typeof Icon>['$props']['name']
const ICONO: Record<TipoCentro, IconName> = {
  permiso: 'lock', pedido: 'terminal', pregunta: 'ask', trabada: 'warn', mr: 'merge', despertador: 'clock', terminada: 'check', mrCamino: 'merge',
}
const permitiendo = ref<string | null>(null)
/** Fila cuyo «Permitir» falló: se dice en la fila (y se anuncia) hasta que se reintenta. */
const fallo = ref<string | null>(null)
const resumen = computed(() => textoResumenFoco(foco.resumen))

function cuando(it: ItemCentro): string {
  return it.tipo === 'despertador' ? t('tablero.avisos.despertadorA', { hora: horaDeAviso(Math.floor(it.ms / 1000)) }) : horaDeAviso(Math.floor(it.ms / 1000))
}

function accionLabel(it: ItemCentro): string {
  if (it.ref) return t('tablero.avisos.accion.verMr')
  if (it.tipo === 'pregunta') return t('tablero.avisos.accion.responder')
  return t('tablero.avisos.accion.abrir')
}

function abrir(it: ItemCentro) {
  haptic(6)
  abrirItemCentro(it)
  emit('cerrar')
}

async function permitir(it: ItemCentro) {
  if (permitiendo.value) return
  permitiendo.value = it.id
  haptic(8)
  fallo.value = null
  try {
    if (!(await permitirDesdeCentro(it))) fallo.value = it.id
  } catch {
    fallo.value = it.id
  } finally {
    permitiendo.value = null
  }
}
</script>

<template>
  <div class="ahora">
    <p v-if="resumen" class="banda resumen" role="status">
      <Icon name="moon" :size="14" />
      <span>{{ resumen }}</span>
      <button type="button" class="banda-x" @click="descartarResumenFoco">{{ t('tablero.avisos.listo') }}</button>
    </p>
    <p v-else-if="foco.activo" class="banda" role="status">
      <Icon name="moon" :size="14" />
      <span>{{ foco.hasta ? t('tablero.avisos.focoHasta', { hora: horaFoco(foco.hasta) }) : t('tablero.avisos.focoActivo') }}</span>
    </p>

    <h3>{{ t('tablero.avisos.necesita') }} <b v-if="necesitanAndo.length" class="num">{{ necesitanAndo.length }}</b></h3>
    <p v-if="!necesitanAndo.length" class="vacio">{{ t('tablero.avisos.nadaEspera') }}</p>
    <TransitionGroup tag="ul" name="fila" class="lista">
      <li v-for="it in necesitanAndo" :key="it.id" :class="['fila', `t-${it.tipo}`]">
        <div v-if="it.tipo === 'pedido' && it.pedidoId && pedidoPestanaPorId(it.pedidoId)" class="pedido">
          <PedidoPestanaCard
            :pedido="pedidoPestanaPorId(it.pedidoId)!"
            :busy="!!pedidosPestana.porId[it.pedidoId]?.enviando"
            :error="pedidosPestana.porId[it.pedidoId]?.error"
            :vista="pedidosPestana.porId[it.pedidoId]?.vista"
            @abrir="abrirPedidoPestana"
            @rechazar="rechazarPedidoPestana"
          />
        </div>
        <template v-else>
          <button type="button" class="cuerpo" @click="abrir(it)">
            <span class="ico" aria-hidden="true"><Icon :name="ICONO[it.tipo]" :size="15" /></span>
            <span class="txt">
              <span class="linea">
                <span class="tipo">{{ t(`tablero.avisos.tipo.${it.tipo}`) }}</span>
                <time>{{ cuando(it) }}</time>
              </span>
              <b class="tit">{{ it.titulo }}</b>
              <span v-if="it.detalle" class="det">{{ it.detalle }}</span>
            </span>
          </button>
          <div class="acciones">
            <button
              v-if="it.tipo === 'permiso' && permisoAprobable(it.sid)"
              type="button"
              class="btn primario"
              :disabled="!!permitiendo"
              :aria-busy="permitiendo === it.id"
              @click="permitir(it)"
            >
              {{ t('tablero.avisos.accion.permitir') }}
            </button>
            <button type="button" class="btn" @click="abrir(it)">{{ accionLabel(it) }}</button>
          </div>
          <p v-if="fallo === it.id" class="fallo" role="alert">{{ t('tablero.avisos.permitirFallo') }}</p>
        </template>
      </li>
    </TransitionGroup>

    <template v-if="informativos.length">
      <h3 class="info-h">{{ t('tablero.avisos.paraSaber') }}</h3>
      <TransitionGroup tag="ul" name="fila" class="lista">
        <li v-for="it in informativos" :key="it.id" :class="['fila', 'info', `t-${it.tipo}`]">
          <button type="button" class="cuerpo" @click="abrir(it)">
            <span class="ico" aria-hidden="true"><Icon :name="ICONO[it.tipo]" :size="14" /></span>
            <span class="txt">
              <span class="linea">
                <span class="tipo">{{ t(`tablero.avisos.tipo.${it.tipo}`) }}</span>
                <time>{{ cuando(it) }}</time>
              </span>
              <b class="tit">{{ it.titulo }}</b>
            </span>
          </button>
        </li>
      </TransitionGroup>
    </template>
  </div>
</template>

<style scoped>
.ahora { display: grid; gap: 4px; padding: 4px 2px 8px; }
h3 { display: flex; align-items: center; gap: 6px; margin: 0; padding: 12px 10px 6px; font-size: var(--t-xs); font-weight: 600; letter-spacing: 0.01em; color: var(--text-3); }
h3 .num { min-width: 18px; height: 18px; padding: 0 5px; display: inline-grid; place-items: center; border-radius: var(--r-pill); font-size: var(--t-xs); color: var(--accent-fill-ink); background: var(--accent-fill); font-variant-numeric: tabular-nums; }
.info-h { color: var(--text-4); padding-top: 18px; }
.vacio { margin: 0; padding: 14px 12px 10px; font-size: var(--t-md); line-height: 1.5; color: var(--text-3); text-wrap: pretty; }
.banda { display: flex; align-items: flex-start; gap: 8px; margin: 6px 6px 2px; padding: 10px 12px; border-radius: var(--r-lg); font-size: var(--t-sm); line-height: 1.45; color: var(--text-2); background: var(--surface-2); box-shadow: var(--sombra-aro); }
.banda :deep(svg) { flex: none; margin-top: 2px; color: var(--accent); }
.banda span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.banda.resumen { background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); color: var(--text); }
.banda-x { flex: none; min-height: 32px; padding: 0 10px; margin: -6px -4px -6px 0; border-radius: var(--r-pill); font-size: var(--t-sm); font-weight: 600; color: var(--accent); touch-action: manipulation; }
.lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.fila { position: relative; display: flex; align-items: center; gap: 8px; padding: 2px 4px 2px 0; border-radius: var(--r-lg); }
.pedido { flex: 1; min-width: 0; padding: 12px 12px 14px; border-radius: var(--r-lg); border: 1px solid var(--line); background: var(--surface-2); }
.cuerpo { flex: 1; min-width: 0; display: flex; align-items: flex-start; gap: 11px; padding: 10px; border-radius: var(--r-lg); text-align: left; touch-action: manipulation; transition: background 0.2s, scale 0.15s ease-out; }
.cuerpo:active { scale: 0.985; }
.cuerpo:focus-visible, .btn:focus-visible, .banda-x:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.ico { flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--r-md); color: var(--text-2); background: var(--surface-2); box-shadow: var(--sombra-aro); }
.t-permiso .ico, .t-trabada .ico { color: var(--st-blocked); background: var(--st-blocked-soft); box-shadow: none; }
.t-pregunta .ico { color: var(--st-working); background: var(--st-working-soft); box-shadow: none; }
.t-mr .ico, .t-despertador .ico { color: var(--accent); background: var(--accent-soft); box-shadow: none; }
.t-terminada .ico { color: var(--st-done); background: var(--st-done-soft); box-shadow: none; }
.info .ico { width: 28px; height: 28px; }
.txt { min-width: 0; flex: 1; display: grid; gap: 2px; }
.linea { display: flex; align-items: baseline; gap: 8px; }
.tipo { flex: 1; min-width: 0; font-size: var(--t-xs); font-weight: 600; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.linea time { flex: none; font-size: var(--t-xs); color: var(--text-4); white-space: nowrap; font-variant-numeric: tabular-nums; }
.tit { min-width: 0; font-size: var(--t-lg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.info .tit { font-size: var(--t-md); font-weight: 560; color: var(--text-2); }
.det { font-size: var(--t-md); line-height: 1.4; color: var(--text-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.acciones { flex: none; display: flex; gap: 6px; }
.fallo { flex-basis: 100%; margin: 0; padding: 0 10px 8px 53px; font-size: var(--t-sm); color: var(--danger); }
.fila:has(.fallo) { flex-wrap: wrap; }
.btn { min-height: 36px; min-width: 44px; padding: 0 12px; border-radius: var(--r-pill); font-size: var(--t-sm); font-weight: 600; color: var(--text-2); background: var(--bg-2); box-shadow: var(--sombra-aro-2); user-select: none; touch-action: manipulation; transition: background 0.2s, color 0.2s, scale 0.15s ease-out, opacity 0.2s; }
.btn:active { scale: var(--press-scale); }
.btn:disabled { opacity: 0.55; pointer-events: none; }
.btn.primario { color: var(--accent-fill-ink); background: var(--accent-fill); box-shadow: var(--sombra-aro-fill); }
@media (hover: hover) and (pointer: fine) {
  .cuerpo:hover { background: var(--surface-hover); }
  .btn:hover { background: var(--surface-hover); color: var(--text); }
  .btn.primario:hover { filter: brightness(1.08); background: var(--accent-fill); color: var(--accent-fill-ink); }
}
@media (max-width: 480px) {
  .fila { flex-wrap: wrap; }
  .acciones { width: 100%; padding: 0 10px 8px 53px; }
  .acciones .btn { flex: 1; min-height: 44px; }
  .banda-x { min-height: 44px; }
}
.fila-enter-active { transition: opacity 0.2s ease-out, transform 0.25s cubic-bezier(0.2, 0, 0, 1); }
.fila-leave-active { transition: opacity 0.15s ease-in; }
.fila-enter-from { opacity: 0; transform: translateY(6px); }
.fila-leave-to { opacity: 0; }
.fila-move { transition: transform 0.25s cubic-bezier(0.2, 0, 0, 1); }
@media (prefers-reduced-motion: reduce) {
  .fila-enter-active, .fila-move { transition: opacity 0.15s; }
  .fila-enter-from { transform: none; }
}
:root[data-motion='soft'] .fila-enter-active, :root[data-motion='soft'] .fila-move { transition: opacity 0.15s; }
:root[data-motion='soft'] .fila-enter-from { transform: none; }
</style>
