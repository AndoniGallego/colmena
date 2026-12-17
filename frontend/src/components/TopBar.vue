<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { boardState, jumpTo, revokeAllSessions } from '../state/app'
import { lib, libVisible } from '../state/biblioteca'
import { piezas } from '../piezas'
import { mrs, mrsVisible, pendientesMrs } from '../state/mrs'
import { abrirLimpieza as abrirLimpiezaSesiones } from '../state/limpieza'
import { desktop } from '../lib/viewport'
import { sesionDeAtencion, type AttentionKind } from '../lib/order'
import { openSessionChat } from '../state/session'
import { summarize } from '../state/boardReducer'
import { clock, useNow } from '../lib/time'
import { setTheme, theme } from '../lib/theme'
import { openAjustes } from '../state/ajustes'
import { openEntornos } from '../state/entornos'
import { openKit } from '../state/kit'
import { abrirNavegadorPc, navegadorPcDisponible } from '../lib/navegadorPcPuente'
import { openTareas } from '../state/tareas'
import { abrirPaleta } from '../state/buscador'
import { etiquetaDe } from '../state/atajosEstado'
import BrandLockup from './BrandLockup.vue'
import SinConexion from './SinConexion.vue'
import Icon from './Icon.vue'
import NavMark from './NavMark.vue'
import AvisosBell from './AvisosBell.vue'
import UsoPlanPill from './UsoPlanPill.vue'
import RollingNumber from './RollingNumber.vue'
import { gsap, isSoft, useGsap } from '../motion'
import { useTopBarMenu } from './useTopBarMenu'
import { ACCIONES_BARRA as AB } from '../lib/accionesBarra'
import { vCartel } from '../lib/vCartel'
import { formatoConteo } from '../lib/formatoConteo'

const seccionesPieza = piezas().flatMap((p) => (p.seccion ? [{ id: p.id, ...p.seccion }] : []))
const piezaVisible = computed(() => seccionesPieza.some((s) => s.visible.value))
function apagarPiezas(salvo = '') {
  for (const s of seccionesPieza) if (s.id !== salvo) s.visible.value = false
}

defineProps<{ compact?: boolean }>()

const now = useNow()
const navegadorPc = navegadorPcDisponible()
function abrirNavegador(): void {
  abrirNavegadorPc().catch((e) => console.warn('[navegador] no se pudo abrir', e))
}
const summary = computed(() => summarize(boardState.value.board))
const chips = computed(() => {
  const s = summary.value
  const all: { kind: AttentionKind; n: number; icon: 'warn' | 'ask' | 'check' | 'pulse' }[] = [
    { kind: 'blocked', n: s.blocked, icon: 'warn' },
    { kind: 'asks', n: s.asks, icon: 'ask' },
    { kind: 'termino', n: s.termino, icon: 'check' },
    { kind: 'working', n: s.working, icon: 'pulse' },
  ]
  return all.filter((c) => c.n > 0).map((c) => ({ ...c, label: t(`tablero.chips.${c.kind}`, c.n) }))
})
/** Bloqueadas y preguntas abren la sesión con lo que espera a la vista; el resto desplaza el tablero. */
function tocarChip(kind: AttentionKind) {
  const sid = sesionDeAtencion(boardState.value.board?.workspaces ?? [], kind)
  if (sid) openSessionChat(sid)
  else jumpTo(kind)
}
const calmLabel = computed(() => (summary.value.total ? t('tablero.topbar.calma') : t('tablero.topbar.sinSesiones')))
const conn = computed(() => boardState.value.connection)
const connLabel = computed(() => ({ live: t('tablero.conexion.live'), connecting: t('tablero.conexion.connecting'), reconnecting: t('tablero.conexion.reconnecting') })[conn.value])

const { run } = useGsap()
const bar = ref<HTMLElement | null>(null)

function toggleTheme(e: MouseEvent) {
  setTheme(theme.value === 'dark' ? 'light' : 'dark', e.currentTarget as HTMLElement)
}

const {
  menuOpen,
  menuConfirming: confirming,
  revoking,
  menuEl,
  menuPop,
  menuPos,
  toggleMenu,
  onDoc,
  onKey,
  revoke,
  closeAllOverlays,
} = useTopBarMenu(revokeAllSessions)
/** refs usados en plantilla (vue-tsc no marca uso vía ref="") */
void menuEl
const chipEls = new Map<string, HTMLElement>()
const chipRef = (kind: string) => (el: unknown) => {
  if (el instanceof HTMLElement) chipEls.set(kind, el)
  else chipEls.delete(kind)
}
watch(
  () => chips.value.map((c) => `${c.kind}:${c.n}`).join(),
  async (_n, o) => {
    if (!o || isSoft()) return
    const before = Object.fromEntries(o.split(',').filter(Boolean).map((x) => x.split(':')))
    await nextTick()
    for (const c of chips.value) {
      const was = Number(before[c.kind] ?? 0)
      const el = chipEls.get(c.kind)
      if (!el || !was || c.n === was) continue
      run(() => gsap.fromTo(el, { scale: c.n > was ? 1.16 : 0.9 }, { scale: 1, duration: 0.5, ease: 'orq.spring', clearProps: 'scale' }))
      if (c.n > was && c.kind !== 'working') {
        // Pulso de color sobre el propio chip: no crea nodos, así no quedan círculos fantasma.
        const col = getComputedStyle(el).color
        run(() => gsap.fromTo(el, { boxShadow: `0 0 0 0 color-mix(in srgb, ${col} 55%, transparent)` }, { boxShadow: `0 0 0 9px color-mix(in srgb, ${col} 0%, transparent)`, duration: 0.6, ease: 'power2.out', clearProps: 'boxShadow' }))
      }
    }
  },
)

watch(menuOpen, async (o) => {
  if (!o || isSoft()) return
  await nextTick()
  const items = menuPop.value?.querySelectorAll(':scope > *')
  if (items?.length) run(() => gsap.from(items, { y: -4, opacity: 0, duration: 0.22, ease: 'power3.out', stagger: 0.025, delay: 0 }))
})

onMounted(() => {
  if (bar.value && !isSoft()) {
    const q = gsap.utils.selector(bar.value)
    run(() =>
      gsap.from([...q('.brand'), ...q('.readout'), ...q('.right > *')], {
        y: -10,
        opacity: 0,
        duration: 0.7,
        ease: 'expo.out',
        stagger: 0.05,
        delay: 0.1,
        clearProps: 'transform,opacity',
      }),
    )
  }
  document.addEventListener('pointerdown', onDoc)
  document.addEventListener('keydown', onKey)
  window.addEventListener('resize', closeAllOverlays)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDoc)
  document.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', closeAllOverlays)
})
</script>

<template>
  <header ref="bar" class="bar" :class="{ compact }">
    <div class="brand">
      <BrandLockup :size="26" :live="conn === 'live'" :working="summary.working > 0" :active="summary.working" :attention="summary.blocked + summary.asks > 0" />
    </div>

    <nav v-if="!compact" class="sections" :aria-label="t('tablero.secciones')">
      <button class="sec" :title="t('tablero.nav.tablero')" :class="{ on: !libVisible && !piezaVisible && !mrsVisible }" :aria-current="!libVisible && !piezaVisible && !mrsVisible ? 'page' : undefined" @click="libVisible = mrsVisible = false; apagarPiezas()">
        <NavMark name="board" :size="15" :active="!libVisible && !piezaVisible && !mrsVisible" /> <span class="sec-lbl">{{ t('tablero.nav.tablero') }}</span>
      </button>
      <button v-if="mrs.habilitado" class="sec" :title="t('tablero.nav.mergeRequests')" :class="{ on: mrsVisible }" :aria-current="mrsVisible ? 'page' : undefined" @click="libVisible = false; apagarPiezas(); mrsVisible = true">
        <NavMark name="merge" :size="15" :active="mrsVisible" /> <span class="sec-lbl">{{ t('tablero.nav.mrs') }}</span>
        <i v-if="pendientesMrs && !mrsVisible" class="sec-dot" role="img" :aria-label="t('tablero.topbar.mrsAtencion')" />
      </button>
      <button
        v-for="sp in seccionesPieza"
        :key="sp.id"
        class="sec"
        :title="sp.titulo"
        :class="{ on: sp.visible.value }"
        :aria-current="sp.visible.value ? 'page' : undefined"
        @click="libVisible = mrsVisible = false; apagarPiezas(sp.id); sp.visible.value = true"
      >
        <NavMark :name="sp.icono" :size="15" :active="sp.visible.value" /> <span class="sec-lbl">{{ sp.titulo }}</span>
      </button>
      <button class="sec" :title="t('tablero.nav.biblioteca')" :class="{ on: libVisible }" :aria-current="libVisible ? 'page' : undefined" @click="mrsVisible = false; apagarPiezas(); libVisible = true">
        <NavMark name="library" :size="15" :active="libVisible" /> <span class="sec-lbl">{{ t('tablero.nav.biblioteca') }}</span>
        <i v-if="lib.newCount && !libVisible" class="sec-dot" role="img" :aria-label="t('tablero.topbar.novedades')" />
      </button>
    </nav>

    <div class="readout" role="group" :aria-label="t('tablero.topbar.resumen')">
      <TransitionGroup name="chipx">
        <button
          v-for="c in chips"
          :key="c.kind"
          :ref="chipRef(c.kind)"
          class="stat hit"
          :data-st="c.kind"
          :title="t('tablero.chips.ir', { n: c.n, label: c.label })"
          :aria-label="t('tablero.chips.ir', { n: c.n, label: c.label })"
          @click="tocarChip(c.kind)"
        >
          <Icon :name="c.icon" :size="13" />
          <b class="num"><RollingNumber v-if="c.n < 1000" :value="c.n" /><template v-else>{{ formatoConteo(c.n) }}</template></b>
          <span class="lbl">{{ c.label }}</span>
        </button>
      </TransitionGroup>
      <span v-if="!chips.length" class="calm">{{ calmLabel }}</span>
    </div>

    <div class="right">
      <UsoPlanPill :compact="compact" />
      <span v-cartel="{ nombre: connLabel, desc: AB.conexion.desc }" class="conn" :data-conn="conn">
        <i />
        <span class="conn-lbl">{{ connLabel }}</span>
      </span>
      <span class="clock num">{{ clock(now) }}</span>
      <button v-if="!compact" class="search" :aria-label="t('tablero.topbar.buscar')" aria-keyshortcuts="Control+K Meta+K" @click="abrirPaleta">
        <Icon name="search" :size="14" />
        <span class="search-lbl">{{ t('tablero.topbar.buscar') }}</span>
        <kbd>{{ etiquetaDe('buscador') }}</kbd>
      </button>
      <button v-else class="icon-btn hit" :aria-label="t('tablero.topbar.buscar')" @click="abrirPaleta"><Icon name="search" :size="16" /></button>
      <AvisosBell />
      <div ref="menuEl" class="menu-wrap">
        <button class="icon-btn hit" :aria-label="t('tablero.topbar.masOpciones')" aria-haspopup="menu" :aria-expanded="menuOpen" @click="toggleMenu">
          <Icon name="dots" :size="16" />
        </button>
        <Teleport to="body">
        <Transition name="pop">
          <div v-if="menuOpen" ref="menuPop" class="menu" role="menu" :style="{ top: `${menuPos.top}px`, right: `${menuPos.right}px` }">
            <button v-if="!confirming" class="item" role="menuitem" @click="menuOpen = false; openAjustes()">
              <Icon name="grid" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.ajustes') }}<small>{{ AB.ajustes.desc }}</small></span>
            </button>
            <button v-if="!confirming" class="item" role="menuitem" @click="toggleTheme($event); menuOpen = false">
              <Icon :name="theme === 'dark' ? 'sun' : 'moon'" :size="14" />
              <span class="item-txt">{{ theme === 'dark' ? t('tablero.menu.temaClaro') : t('tablero.menu.temaOscuro') }}<small>{{ AB.tema.desc }}</small></span>
            </button>
            <button v-if="!confirming" class="item" role="menuitem" @click="menuOpen = false; openEntornos()">
              <Icon name="monitor" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.entornos') }}<small>{{ AB.entornos.desc }}</small></span>
            </button>
            <button v-if="!confirming" class="item" role="menuitem" @click="menuOpen = false; openKit()">
              <Icon name="sparkle" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.kit') }}<small>{{ AB.kit.desc }}</small></span>
            </button>
            <button v-if="!confirming && navegadorPc" class="item" role="menuitem" @click="menuOpen = false; abrirNavegador()">
              <Icon name="globe" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.navegador') }}<small>{{ AB.navegador.desc }}</small></span>
            </button>
            <button v-if="!confirming" class="item" role="menuitem" @click="menuOpen = false; openTareas()">
              <Icon name="clock" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.tareas') }}<small>{{ AB.tareas.desc }}</small></span>
            </button>
            <button v-if="!confirming && desktop" class="item" role="menuitem" @click="menuOpen = false; abrirLimpiezaSesiones()">
              <Icon name="broom" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.limpiar') }}<small>{{ AB.limpiar.desc }}</small></span>
            </button>
            <button v-if="!confirming" class="item" role="menuitem" @click="confirming = true">
              <Icon name="power" :size="14" />
              <span class="item-txt">{{ t('tablero.menu.salir') }}<small>{{ AB.salir.desc }}</small></span>
            </button>
            <div v-else class="confirm">
              <p>{{ t('tablero.menu.confirmar') }}</p>
              <div class="confirm-actions">
                <button class="c-btn" :disabled="revoking" @click="confirming = false">{{ t('comun.cancelar') }}</button>
                <button class="c-btn danger" :disabled="revoking" @click="revoke">{{ revoking ? t('tablero.menu.saliendo') : t('tablero.menu.salirBoton') }}</button>
              </div>
            </div>
          </div>
        </Transition>
        </Teleport>
      </div>
    </div>
  </header>
  <SinConexion v-if="compact" />
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 12px 20px;
  padding-top: max(12px, env(safe-area-inset-top));
  padding-left: max(20px, env(safe-area-inset-left));
  padding-right: max(20px, env(safe-area-inset-right));
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--bg) 80%, transparent);
  backdrop-filter: blur(10px);
  position: relative;
  z-index: 5;
}
.brand {
  display: flex;
  align-items: center;
  --mark-cut: var(--bg);
}
.sections {
  display: flex;
  gap: 2px;
  margin-left: 6px;
  padding: 3px;
  border-radius: var(--r-pill);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
}
.sec {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px 0 10px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  font-weight: 540;
  color: var(--text-3);
  transition: color 0.25s, background 0.3s, scale 0.3s var(--spring);
}
.sec:hover {
  color: var(--text);
}
.sec.on {
  color: var(--text);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro-2);
}
.sec.on :deep(svg) {
  color: var(--accent);
}
.sec:active {
  scale: var(--press-scale);
}
.sec-lbl {
  display: inline-block;
  max-width: 90px;
  overflow: hidden;
  white-space: nowrap;
  transition: max-width 0.45s var(--spring), opacity 0.3s;
}
/* Con cinco secciones no entran todas las etiquetas junto al readout: las inactivas quedan solo con el ícono. */
@media (max-width: 1919px) {
  .sec:not(.on) { padding: 0 9px; gap: 0; }
  .sec:not(.on) .sec-lbl { max-width: 0; opacity: 0; }
}
:root[data-motion='soft'] .sec-lbl { transition: none; }
.sec-miel {
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: var(--r-pill);
  display: grid;
  place-items: center;
  margin-left: 2px;
  font-size: var(--t-2xs);
  font-weight: 700;
  line-height: 1;
  background: var(--miel);
  color: var(--bg);
}
.sec-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--r-circulo);
  background: var(--accent-marca);
  box-shadow: var(--sombra-brillo-8);
}
.readout {
  display: flex;
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: clip;
  gap: 6px;
  margin-left: 14px;
  padding-left: 18px;
  border-left: 1px solid var(--line);
  position: relative;
  align-items: center;
}
.stat {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  height: 28px;
  padding: 0 10px 0 8px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  color: var(--c);
  background: var(--bg-soft);
  transition: scale 0.3s var(--spring), background 0.2s, opacity 0.3s, box-shadow 0.3s;
}
.stat[data-st='working'] { --c: var(--st-working); --bg-soft: var(--st-working-soft); }
.stat[data-st='termino'] { --c: var(--st-done); --bg-soft: var(--st-done-soft); }
.stat[data-st='blocked'],
.stat[data-st='asks'] { --c: var(--st-blocked); --bg-soft: var(--st-blocked-soft); }
.stat:hover {
  background: color-mix(in srgb, var(--c) 22%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 35%, transparent), 0 4px 18px -6px var(--c);
}
.stat:active { scale: var(--press-scale); }
.stat[data-st='blocked'] :deep(svg),
.stat[data-st='asks'] :deep(svg) {
  animation: nudge 4.2s var(--ease-in-out) infinite;
  transform-origin: 50% 80%;
}
@keyframes nudge {
  0%, 82%, 100% { transform: rotate(0); }
  86% { transform: rotate(-14deg); }
  90% { transform: rotate(11deg); }
  94% { transform: rotate(-6deg); }
}
.stat b {
  font-weight: 650;
  font-size: var(--t-md);
}
.stat[data-st='working'] :deep(svg) { animation: pulse-dot 1.8s var(--ease-in-out) infinite; }
.lbl { color: var(--c); font-weight: 520; }
.calm {
  font-size: var(--t-md);
  color: var(--text-4);
  padding: 0 4px;
  white-space: nowrap;
}
.chipx-enter-active { transition: transform 0.5s var(--spring), opacity 0.25s; }
.chipx-leave-active { transition: transform 0.2s, opacity 0.2s; position: absolute; }
.chipx-enter-from, .chipx-leave-to { opacity: 0; transform: scale(0.6); }

.right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 14px;
}
.conn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.conn i {
  width: 7px;
  height: 7px;
  border-radius: var(--r-circulo);
  background: var(--st-blocked);
  transition: background 0.4s;
}
.conn[data-conn='live'] i {
  position: relative;
  background: var(--st-done);
}
.conn[data-conn='live'] i::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: var(--r-circulo);
  background: var(--st-done);
  pointer-events: none;
  animation: ring 2.4s var(--ease-out) infinite;
}
.conn[data-conn='reconnecting'] i,
.conn[data-conn='connecting'] i {
  animation: blink 1s steps(2, jump-none) infinite;
}
.conn,
.clock {
  white-space: nowrap;
  flex: none;
}
.clock {
  font-size: var(--t-md);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.icon-btn {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: var(--r-md);
  color: var(--text-2);
  border: 1px solid var(--line);
  transition: background 0.2s, color 0.2s, scale 0.3s var(--spring), border-color 0.2s;
}
.icon-btn:hover {
  background: var(--surface-hover);
  color: var(--text);
  border-color: var(--line-2);
}
.icon-btn:active {
  scale: var(--press-scale);
}
.search {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 6px 0 11px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  font-size: var(--t-md);
  color: var(--text-3);
  transition: background 0.2s, color 0.2s, border-color 0.2s, scale 0.3s var(--spring);
}
.search:hover {
  background: var(--surface-hover);
  color: var(--text);
  border-color: var(--line-2);
}
.search:active { scale: var(--press-scale); }
.search kbd {
  height: 20px;
  padding: 0 6px;
  display: inline-grid;
  place-items: center;
  border-radius: var(--r-xs);
  font: 600 10.5px/1 var(--font-ui);
  color: var(--text-3);
  background: var(--keycap);
  box-shadow: inset 0 0 0 1px var(--keycap-rim);
}
.menu-wrap {
  position: relative;
}
.menu {
  position: fixed;
  width: 262px;
  padding: 4px;
  border-radius: var(--r-12);
  background: var(--surface-2);
  box-shadow: var(--shadow-pop);
  transform-origin: top right;
  z-index: var(--z-top);
}
.item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 9px 10px;
  border-radius: var(--r-sm);
  font-size: var(--t-md);
  color: var(--text-2);
  text-align: left;
  transition: background 0.2s, color 0.2s;
}
.item:hover {
  background: var(--surface-hover);
  color: var(--text);
}
.confirm {
  padding: 6px 6px 4px;
}
.item-txt {
  display: grid;
  gap: 1px;
}
.item-txt small {
  font-size: var(--t-sm);
  line-height: 1.3;
  color: var(--text-4);
}
.confirm p {
  margin: 0 0 10px;
  font-size: var(--t-md);
  line-height: 1.45;
  color: var(--text-2);
}
.confirm-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}
.c-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  font-size: var(--t-md);
  font-weight: 540;
  color: var(--text-2);
  transition: background 0.2s, scale 0.3s var(--spring), opacity 0.2s;
}
.c-btn:hover {
  background: var(--surface-hover);
}
.c-btn:active {
  scale: var(--press-scale);
}
.c-btn:disabled {
  opacity: 0.5;
  pointer-events: none;
}
.c-btn.danger {
  background: color-mix(in srgb, var(--danger) 16%, transparent);
  color: var(--danger);
}
.c-btn.danger:hover {
  background: color-mix(in srgb, var(--danger) 26%, transparent);
}
.pop-enter-active { transition: opacity 0.15s, transform 0.25s var(--ease-out); }
.pop-leave-active { transition: opacity 0.12s, transform 0.12s; }
.pop-enter-from,
.pop-leave-to { opacity: 0; transform: scale(0.92) translateY(-4px); }
@media (max-width: 1023px) {
  .right { gap: 10px; }
}
/* La barra de escritorio medía ~1550px con todo a la vista: se va resumiendo para entrar desde 1024px.
   Los chips y el buscador conservan su texto en title/aria-label. */
@media (max-width: 1599px) {
  .lbl { display: none; }
  .stat { padding: 0 9px 0 7px; }
}
@media (max-width: 1279px) {
  .clock,
  .conn-lbl,
  .search-lbl { display: none; }
  .right { gap: 10px; }
  .search { padding: 0 6px 0 9px; gap: 6px; }
}

@keyframes pulse-dot {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.75); }
}
@keyframes ring {
  0% { transform: scale(1); opacity: 1; }
  70%, 100% { transform: scale(2.7143); opacity: 0; }
}
@keyframes blink {
  50% { opacity: 0.25; }
}

.compact {
  padding: 10px 12px;
  padding-top: max(10px, env(safe-area-inset-top));
  gap: 8px;
}
.compact .right { gap: 4px; }
.compact .right .icon-btn,
.compact .right :deep(.bell) { width: 30px; }
.compact .readout {
  margin-left: 0;
  padding-left: 10px;
  gap: 5px;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
}
.compact .lbl,
.compact .conn-lbl,
.compact .clock {
  display: none;
}
.compact .stat {
  padding: 0 9px 0 7px;
  gap: 4px;
}
.compact .conn[data-conn='live'] i { animation: none; }
@media (max-width: 440px) {
  .compact .brand :deep(.word) { display: none; }
  .compact .readout { border-left: 0; padding-left: 2px; gap: 4px; overflow: hidden; }
  .compact .stat { padding: 0 6px 0 5px; gap: 3px; }
  /* Con la pastilla del plan, a 390px la barra medía 420: se compacta el resto. El punto de conexión sobra:
     SinConexion avisa con una franja cuando se cae. */
  .compact { gap: 6px; }
  .compact .right { gap: 2px; }
  .compact .right .icon-btn,
  .compact .right :deep(.bell) { width: 28px; }
  .compact .conn { display: none; }
}
@media (max-width: 340px) {
  .compact { padding-left: 8px; padding-right: 8px; gap: 4px; }
}
@media (pointer: coarse) {
  .stat { min-height: 44px; }
}

/* táctil: sin vidrio (el blur de una barra fija se recalcula con cada scroll y gasta batería) */
@media (pointer: coarse) {
  .bar {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: color-mix(in srgb, var(--bg) 94%, transparent);
  }
}
</style>
