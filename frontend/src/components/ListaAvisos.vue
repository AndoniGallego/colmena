<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import type { Aviso } from '../api/types'
import { agruparAvisos, horaDeAviso, iconoAviso, type AvisoDePieza } from '../lib/avisos'
import {
  abrirPedidoPestana,
  pedidoPestanaPorId,
  pedidoPestanaPendiente,
  pedidosPestana,
  rechazarPedidoPestana,
} from '../state/pedidosPestana'
import PedidoPestanaCard from './PedidoPestanaCard.vue'
import Icon from './Icon.vue'

/** La lista de avisos agrupada por día: la usan la campana de Colmena y el centro del notch. */
const props = withDefaults(
  defineProps<{ items: Aviso[]; nuevosDesde: number; hayMas?: boolean; cargandoMas?: boolean; avisosDePiezas?: (AvisoDePieza & { acento?: boolean })[] }>(),
  { hayMas: false, cargandoMas: false, avisosDePiezas: () => [] },
)
const emit = defineEmits<{ tocar: [a: Aviso]; mas: [] }>()

/** Por qué un aviso no salió (todavía) al celu, según lo que anota el servidor. */
const MOTIVOS: Record<string, string> = { 'en la app': 'tablero.avisos.enLaApp', agrupado: 'tablero.avisos.agrupado', 'en foco': 'tablero.avisos.enFoco', 'siguió': 'tablero.avisos.siguio' }
const motivoTexto = (m: string) => t(MOTIVOS[m] ?? 'tablero.avisos.noLlego')
const grupos = computed(() => agruparAvisos(props.items))
const kindsAcento = computed(() => props.avisosDePiezas.filter((p) => p.acento).map((p) => p.kind))

function cardDeAviso(a: { pedido?: string }) {
  return a.pedido ? pedidoPestanaPorId(a.pedido) : undefined
}
</script>

<template>
  <div v-for="g in grupos" :key="g.fecha" class="grp">
    <h3>{{ g.label }}</h3>
    <template v-for="a in g.items" :key="a.id">
      <div
        v-if="a.kind === 'pestana' && a.pedido && pedidoPestanaPendiente(a.pedido) && cardDeAviso(a)"
        class="item pestana-fill"
        :class="{ nuevo: a.id > nuevosDesde }"
      >
        <PedidoPestanaCard
          :pedido="cardDeAviso(a)!"
          :busy="!!pedidosPestana.porId[a.pedido]?.enviando"
          :error="pedidosPestana.porId[a.pedido]?.error"
          :vista="pedidosPestana.porId[a.pedido]?.vista"
          @abrir="abrirPedidoPestana"
          @rechazar="rechazarPedidoPestana"
        />
      </div>
      <button
        v-else
        type="button"
        class="item"
        :class="[`k-${a.kind}`, { nuevo: a.id > nuevosDesde, acento: kindsAcento.includes(a.kind) }]"
        @click="emit('tocar', a)"
      >
        <span class="ico" aria-hidden="true"><Icon :name="iconoAviso(a.kind, avisosDePiezas)" :size="15" /></span>
        <span class="txt">
          <span class="line">
            <b class="tit">{{ a.titulo }}</b>
            <time>{{ horaDeAviso(a.ts) }}</time>
          </span>
          <span v-if="a.cuerpo" class="body">{{ a.cuerpo }}</span>
          <span v-if="!a.entregado" class="meta">
            <i class="off">{{ motivoTexto(a.motivo) }}</i>
          </span>
        </span>
      </button>
    </template>
  </div>
  <button v-if="hayMas" type="button" class="more" :disabled="cargandoMas" @click="emit('mas')">{{ cargandoMas ? t('tablero.avisos.cargando') : t('tablero.avisos.antiguos') }}</button>
</template>

<style scoped>
.grp h3 { position: sticky; top: 0; z-index: 1; margin: 0; padding: 12px 10px 6px; font-size: var(--t-xs); font-weight: 600; letter-spacing: 0.01em; color: var(--text-4); background: linear-gradient(var(--surface) 70%, transparent); }
.item { display: flex; align-items: flex-start; gap: 11px; width: 100%; padding: 11px 10px; border-radius: var(--r-lg); text-align: left; position: relative; transition: background 0.2s, scale 0.3s var(--spring); }
.pestana-fill { display: block; padding: 12px 12px 14px; border: 1px solid var(--line); background: var(--surface-2); }
.item:hover { background: var(--surface-hover); }
.item:active { scale: 0.985; }
.item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.ico { position: relative; flex: none; width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--r-md); color: var(--text-2); background: var(--surface-2); box-shadow: var(--sombra-aro); }
.item.nuevo .ico::after { content: ''; position: absolute; top: -2px; right: -2px; width: 8px; height: 8px; border-radius: var(--r-circulo); background: var(--accent-marca); box-shadow: 0 0 0 2px var(--surface), 0 0 8px var(--accent); }
.k-asks .ico { color: var(--st-working); background: var(--st-working-soft); box-shadow: none; }
.k-blocked .ico { color: var(--st-blocked); background: var(--st-blocked-soft); box-shadow: none; }
.k-done .ico { color: var(--st-done); background: var(--st-done-soft); box-shadow: none; }
.acento .ico { color: var(--accent); background: var(--accent-soft); box-shadow: none; }
.txt { min-width: 0; flex: 1; display: grid; gap: 3px; }
.line { display: flex; align-items: baseline; gap: 8px; }
.tit { min-width: 0; flex: 1; font-size: var(--t-lg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.line time { flex: none; font-size: var(--t-sm); color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.body { font-size: var(--t-md); line-height: 1.4; color: var(--text-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
.meta { display: flex; gap: 6px; flex-wrap: wrap; }
.meta .off { font-style: normal; font-size: var(--t-xs); color: var(--text-3); }
.more { display: block; margin: 8px auto 0; height: 36px; padding: 0 16px; border-radius: var(--r-pill); font-size: var(--t-md); font-weight: 560; color: var(--text-2); background: var(--surface-2); box-shadow: var(--sombra-aro-2); }
.more:disabled { opacity: 0.6; }
</style>
