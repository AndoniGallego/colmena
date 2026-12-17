<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { piezas } from '../piezas'
import { desktop } from '../lib/viewport'
import { gsap, haptic, isSoft, useGsap } from '../motion'
import { abrirAvisos, av, cerrarAvisos, irAAviso, marcarTodoLeido, masAvisos, refrescarAvisos } from '../state/avisos'
import { pedidosPestana } from '../state/pedidosPestana'
import ListoOverlay from './ListoOverlay.vue'
import ListaAvisos from './ListaAvisos.vue'
import CentroAhora from './CentroAhora.vue'
import Icon from './Icon.vue'
import { cuentaCampana, necesitanAndo, pestanaCentro, prepararCentro, prepararCentroUnaVez } from '../state/centroActividad'
import { alternarFoco, cargarFoco, foco } from '../state/foco'
import { ACCIONES_BARRA } from '../lib/accionesBarra'
import { vCartel } from '../lib/vCartel'

const { run } = useGsap()
const btn = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const pos = ref({ top: 0, right: 0 })
const avisosDePiezas = piezas().flatMap((p) => (p.avisos ? [p.avisos] : []))
/** La campana cuenta primero lo que te espera; si no hay nada, los avisos sin leer. */
const esperan = computed(() => cuentaCampana.value)
const cuenta = computed(() => esperan.value || av.noLeidos)
const enAhora = computed(() => necesitanAndo.value.length)
// Las fuentes que no se cargan solas (MRs, despertadores) se traen al montar: la cuenta no salta al abrir.
onMounted(() => {
  prepararCentroUnaVez()
  void cargarFoco()
})
const badge = computed(() => (cuenta.value > 99 ? '99+' : String(cuenta.value)))
const ariaCampana = computed(() => {
  if (esperan.value) return t('tablero.avisos.centroEsperan', { n: esperan.value })
  return av.noLeidos ? t('tablero.avisos.sinLeer', { n: av.noLeidos }) : t('tablero.avisos.centro')
})

function toggle() {
  haptic(5)
  if (av.open) return cerrarAvisos()
  const r = btn.value?.getBoundingClientRect()
  if (r) pos.value = { top: r.bottom + 10, right: Math.max(8, window.innerWidth - r.right - 4) }
  pestanaCentro.value = 'ahora'
  prepararCentro()
  void cargarFoco()
  void abrirAvisos()
}

function elegir(p: 'ahora' | 'historial') {
  haptic(4)
  pestanaCentro.value = p
}

/** Flechas, Inicio y Fin mueven entre las pestañas (patrón de tabs). */
function teclaTabs(e: KeyboardEvent) {
  const orden = ['ahora', 'historial'] as const
  const i = orden.indexOf(pestanaCentro.value)
  let j = i
  if (e.key === 'ArrowRight') j = (i + 1) % orden.length
  else if (e.key === 'ArrowLeft') j = (i + orden.length - 1) % orden.length
  else if (e.key === 'Home') j = 0
  else if (e.key === 'End') j = orden.length - 1
  else return
  e.preventDefault()
  pestanaCentro.value = orden[j]
  void nextTick(() => document.getElementById(`centro-tab-${orden[j]}`)?.focus())
}

function focoRapido() {
  haptic(6)
  void alternarFoco()
}

const { onKeydown } = useFocusTrap(panel, () => av.open, { onEscape: cerrarAvisos })

watch(
  () => av.noLeidos,
  async (n, o) => {
    if (!(n > o) || isSoft() || !btn.value) return
    run(() => gsap.fromTo(btn.value, { rotation: -14 }, { rotation: 0, duration: 0.6, ease: 'orq.spring' }))
  },
)

watch(
  () => av.loaded && av.open && pestanaCentro.value === 'historial',
  async (ready) => {
    if (!ready || isSoft()) return
    await nextTick()
    const rows = panel.value?.querySelectorAll('.item')
    if (rows?.length) run(() => gsap.from(Array.from(rows).slice(0, 12), { y: 10, opacity: 0, duration: 0.4, ease: 'power3.out', stagger: 0.03, clearProps: 'transform,opacity' }))
  },
)

function tocar(a: Parameters<typeof irAAviso>[0]) {
  haptic(6)
  irAAviso(a)
}
</script>

<template>
  <button ref="btn" v-cartel="ACCIONES_BARRA.avisos" class="bell hit" :class="{ espera: esperan > 0, foco: foco.activo }" :aria-label="ariaCampana" aria-haspopup="dialog" :aria-expanded="av.open" @click="toggle">
    <Icon :name="foco.activo ? 'bell-off' : 'bell'" :size="16" />
    <Transition name="pip">
      <b v-if="cuenta" class="pip num">{{ badge }}</b>
    </Transition>
  </button>

  <Teleport to="body">
    <Transition name="av">
      <div v-if="av.open" class="av" :class="{ wide: desktop }" @keydown="onKeydown">
        <div class="back" @click="cerrarAvisos" />
        <section ref="panel" class="panel" role="dialog" aria-modal="true"
          :aria-label="t('tablero.avisos.centro')" tabindex="-1" :style="desktop ? { top: `${pos.top}px`, right: `${pos.right}px` } : undefined">
          <ListoOverlay :visible="pedidosPestana.listo" :texto="pedidosPestana.listoTxt" />
          <header class="top">
            <h2><Icon name="bell" :size="17" /> {{ t('tablero.avisos.centro') }}</h2>
            <button type="button" class="foco-btn" role="switch" :aria-checked="foco.activo" :aria-label="t('tablero.avisos.focoAria')" :disabled="foco.busy" @click="focoRapido">
              <Icon name="moon" :size="13" /> {{ t('tablero.avisos.foco') }}
            </button>
            <button class="x" :aria-label="t('comun.cerrar')" @click="cerrarAvisos"><Icon name="close" :size="16" /></button>
          </header>
          <div class="tabs" role="tablist" @keydown="teclaTabs">
            <button id="centro-tab-ahora" type="button" role="tab" class="tab" aria-controls="centro-panel" :aria-selected="pestanaCentro === 'ahora'" :tabindex="pestanaCentro === 'ahora' ? 0 : -1" @click="elegir('ahora')">
              {{ t('tablero.avisos.ahora') }} <b v-if="enAhora" class="tab-n num">{{ enAhora }}</b>
            </button>
            <button id="centro-tab-historial" type="button" role="tab" class="tab" aria-controls="centro-panel" :aria-selected="pestanaCentro === 'historial'" :tabindex="pestanaCentro === 'historial' ? 0 : -1" @click="elegir('historial')">
              {{ t('tablero.avisos.historial') }}
            </button>
            <button v-if="pestanaCentro === 'historial' && av.noLeidos" class="mark" @click="marcarTodoLeido"><Icon name="check" :size="13" /> {{ t('tablero.avisos.marcarTodo') }}</button>
          </div>

          <div id="centro-panel" class="scroll" role="tabpanel" :aria-labelledby="`centro-tab-${pestanaCentro}`">
            <CentroAhora v-if="pestanaCentro === 'ahora'" @cerrar="cerrarAvisos" />
            <template v-else>
              <p v-if="av.error && !av.loaded" class="msg err" role="alert">
                {{ av.error }} <button class="link" @click="refrescarAvisos">{{ t('tablero.reintentar') }}</button>
              </p>
              <div v-else-if="av.loading && !av.loaded" class="skels" aria-hidden="true"><i v-for="n in 4" :key="n" /></div>
              <p v-else-if="!av.items.length" class="msg">{{ t('tablero.avisos.vacio') }}</p>

              <ListaAvisos
                v-else
                :items="av.items"
                :nuevos-desde="av.nuevosDesde"
                :hay-mas="av.hayMas"
                :cargando-mas="av.loadingMore"
                :avisos-de-piezas="avisosDePiezas"
                @tocar="tocar"
                @mas="masAvisos"
              />
            </template>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.bell { position: relative; width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--r-md); color: var(--text-2); border: 1px solid var(--line); transition: background 0.2s, color 0.2s, scale 0.3s var(--spring), border-color 0.2s; }
.bell:hover { background: var(--surface-hover); color: var(--text); border-color: var(--line-2); }
.bell:active { scale: var(--press-scale); }
.pip { position: absolute; top: -3px; right: -3px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: var(--r-md); display: grid; place-items: center; font-size: var(--t-xs); font-weight: 700; line-height: 1; background: var(--accent-fill); color: var(--accent-fill-ink); box-shadow: 0 0 0 2px var(--bg), 0 0 10px -1px var(--accent); }
.pip-enter-active { transition: transform 0.5s var(--spring), opacity 0.2s; }
.pip-leave-active { transition: transform 0.15s, opacity 0.15s; }
.pip-enter-from, .pip-leave-to { transform: scale(0.3); opacity: 0; }
.av { position: fixed; inset: 0; z-index: calc(var(--z-hoja) + 8); display: flex; align-items: flex-end; justify-content: center; }
.back { position: absolute; inset: 0; background: rgb(6 8 7 / 0.55); }
:root[data-theme='light'] .back { background: rgb(30 34 30 / 0.35); }
.wide .back { background: transparent; }
.bell.espera { color: var(--text); border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
/* En el celu es una hoja a pantalla completa; en la PC, un panel bajo la campana. */
.panel { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--surface); outline: none; overflow: hidden; padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }
.wide .panel { position: fixed; inset: auto; width: 440px; max-height: min(76vh, 680px); border-radius: var(--r-card); border: 1px solid var(--line-2); box-shadow: var(--shadow-pop); padding: 0; transform-origin: top right; }
.top { display: flex; align-items: center; gap: 8px; padding: 10px 10px 8px 18px; flex: none; }
.foco-btn { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0 11px; border-radius: var(--r-pill); font-size: var(--t-sm); font-weight: 600; color: var(--text-3); background: var(--bg-2); box-shadow: var(--sombra-aro-2); user-select: none; touch-action: manipulation; transition: background 0.2s, color 0.2s, scale 0.15s ease-out, box-shadow 0.2s; }
.foco-btn[aria-checked='true'] { color: var(--accent); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.foco-btn:active { scale: var(--press-scale); }
.foco-btn:disabled { opacity: 0.6; }
.foco-btn:focus-visible, .tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tabs { display: flex; align-items: center; gap: 4px; padding: 0 12px 8px; flex: none; border-bottom: 1px solid var(--line); }
.tab { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px; border-radius: var(--r-pill); font-size: var(--t-md); font-weight: 560; color: var(--text-3); user-select: none; touch-action: manipulation; transition: background 0.2s, color 0.2s; }
.tab[aria-selected='true'] { color: var(--text); background: var(--surface-2); box-shadow: var(--sombra-aro); }
.tab-n { min-width: 18px; height: 18px; padding: 0 5px; display: inline-grid; place-items: center; border-radius: var(--r-pill); font-size: var(--t-xs); font-weight: 700; color: var(--accent-fill-ink); background: var(--accent-fill); }
.tabs .mark { margin-left: auto; }
@media (max-width: 480px) {
  .foco-btn, .tab, .mark { min-height: 44px; }
  .x { width: 44px; height: 44px; }
}
@media (hover: hover) and (pointer: fine) {
  .foco-btn:hover { color: var(--text); }
  .tab:hover { color: var(--text); }
}
h2 { display: flex; align-items: center; gap: 8px; margin: 0 auto 0 0; font-family: var(--font-display); font-size: 17px; font-weight: 600; letter-spacing: -0.02em; }
h2 :deep(svg) { color: var(--accent); }
.mark { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0 11px; border-radius: var(--r-pill); font-size: var(--t-sm); font-weight: 600; color: var(--accent); background: var(--accent-soft); transition: filter 0.2s, scale 0.3s var(--spring); }
.mark:hover { filter: brightness(1.1); }
.mark:active { scale: var(--press-scale); }
.x { width: 40px; height: 40px; display: grid; place-items: center; border-radius: var(--r-circulo); color: var(--text-3); transition: background 0.2s, color 0.2s; }
.x:active { scale: var(--press-scale); }
@media (hover: hover) and (pointer: fine) { .x:hover { background: var(--surface-hover); color: var(--text); } }
.scroll { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 8px 14px; }
.msg { margin: 0; padding: 26px 18px; text-align: center; font-size: var(--t-lg); line-height: 1.5; color: var(--text-3); }
.msg.err { color: var(--danger); }
.link { font-weight: 600; color: var(--accent); }
.skels { display: grid; gap: 10px; padding: 12px 10px; }
.skels i { display: block; height: 52px; border-radius: var(--r-lg); background: var(--surface-2); animation: pulse 1.4s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.5; } }
.av-enter-active .panel { transition: transform 0.5s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.25s; }
.wide.av-enter-active .panel { transition: transform 0.55s var(--spring), opacity 0.25s; }
.av-enter-active .back, .av-leave-active .back { transition: opacity 0.25s; }
.av-leave-active .panel { transition: transform 0.25s var(--ease-in-out), opacity 0.2s; }
.av-enter-from .back, .av-leave-to .back { opacity: 0; }
.av-enter-from .panel, .av-leave-to .panel { transform: translateY(100%); }
.wide.av-enter-from .panel, .wide.av-leave-to .panel { transform: translateY(-8px) scale(0.96); opacity: 0; }
:root[data-motion='soft'] .av-enter-active .panel, :root[data-motion='soft'] .av-leave-active .panel { transition: opacity 0.15s; }
:root[data-motion='soft'] .av-enter-from .panel, :root[data-motion='soft'] .av-leave-to .panel { transform: none; opacity: 0; }
</style>
