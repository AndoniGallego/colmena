<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Mr } from '../api/mrsApi'
import { t } from '../i18n'
import { ago, useNow } from '../lib/time'
import { animateViewEnter, Flip, gsap, haptic, isSoft, useGsap } from '../motion'
import { boardState } from '../state/app'
import { cargarMrs, crearRequest, cuenta, enCamino, enPausa, mrs, necesitan, ponerVigilar, sesionDeMr, visibles } from '../state/mrs'
import { openSessionId } from '../state/session'
import EmptyState from './EmptyState.vue'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'
import MrCreateSheet from './MrCreateSheet.vue'
import MrFila from './MrFila.vue'
import MrPausados from './MrPausados.vue'
import MrPinSheet from './MrPinSheet.vue'
import MrReviewersSheet from './MrReviewersSheet.vue'
import RollingNumber from './RollingNumber.vue'
import SegControl from './SegControl.vue'
import SkeletonList from './SkeletonList.vue'
import SwitchFila from './SwitchFila.vue'
import ViewFrame from './ViewFrame.vue'

const props = defineProps<{ visible: boolean }>()
const { run } = useGsap()
const now = useNow()
const scroller = ref<HTMLElement | null>(null)
const lista = () => scroller.value?.querySelector<HTMLElement>('.bandeja') ?? null

const crear = ref(false)
const crearSesion = ref<string | null>(null)
function nuevo(sessionId: string | null = null) {
  haptic(5)
  crearSesion.value = sessionId ?? openSessionId.value
  crear.value = true
}
watch(crearRequest, (r) => r && nuevo(r.sessionId))

const reviewersDe = ref<string | null>(null)

const filtros = computed(() => [
  { value: 'todos' as const, label: t('cambios.mrs.todos', { n: visibles.value.length }) },
  { value: 'autor' as const, label: t('cambios.mrs.mios', { n: cuenta.value.autor }) },
  { value: 'revisor' as const, label: t('cambios.mrs.aRevisar', { n: cuenta.value.revisor }) },
])
const pausaAbierta = ref(false)
watch(() => enPausa.value.length, (n) => n || (pausaAbierta.value = false))
const vacioMsg = computed(() => {
  if (enPausa.value.length && !visibles.value.length) return t('cambios.mrs.vacioPausa')
  if (mrs.filtro === 'revisor') return t('cambios.mrs.vacioRevisor')
  if (mrs.filtro === 'autor') return t('cambios.mrs.vacioAutor')
  return t('cambios.mrs.vacioTodos')
})
const actualizado = computed(() => (mrs.actualizado ? ago(new Date(mrs.actualizado * 1000).toISOString(), now.value) : ''))

/** Nombre de cada sesión abierta, para decir en la fila dónde se trabaja el MR. */
const nombresSesion = computed(() => {
  const out: Record<string, string> = {}
  for (const ws of boardState.value.board?.workspaces ?? [])
    for (const tab of ws.tabs)
      for (const a of tab.agents) if (a.session_id) out[a.session_id] = a.title || tab.label || ws.label
  return out
})
function sesionDe(ref: string) {
  const id = sesionDeMr(ref)
  return id ? { id, nombre: nombresSesion.value[id] || t('cambios.mrs.suSesion') } : null
}

type Linea =
  | { key: string; tipo: 'grupo'; grupo: 'necesita' | 'camino'; titulo: string; n: number }
  | { key: string; tipo: 'aldia' }
  | { key: string; tipo: 'quieto' }
  | { key: string; tipo: 'mr'; grupo: 'necesita' | 'camino'; m: Mr }

/** Una sola lista con los dos grupos: una fila que cambia de grupo se mueve, no se rearma. */
const lineas = computed<Linea[]>(() => {
  if (!visibles.value.length) return []
  const out: Linea[] = [{ key: 'g-necesita', tipo: 'grupo', grupo: 'necesita', titulo: t('cambios.mrs.necesita'), n: necesitan.value.length }]
  if (!necesitan.value.length) out.push({ key: 'aldia', tipo: 'aldia' })
  for (const m of necesitan.value) out.push({ key: m.ref, tipo: 'mr', grupo: 'necesita', m })
  // En camino va siempre: en pantalla ancha es la segunda columna; en angosta, vacío, no se muestra.
  out.push({ key: 'g-camino', tipo: 'grupo', grupo: 'camino', titulo: t('cambios.mrs.enCamino'), n: enCamino.value.length })
  if (!enCamino.value.length) out.push({ key: 'quieto', tipo: 'quieto' })
  for (const m of enCamino.value) out.push({ key: m.ref, tipo: 'mr', grupo: 'camino', m })
  return out
})
const orden = computed(() => lineas.value.map((l) => l.key).join('\n'))

function refrescar() {
  if (mrs.refreshing) return
  haptic(6)
  void cargarMrs(false, true)
}

const pullInd = ref<HTMLElement | null>(null)
let pullDist = 0
let startY: number | null = null
function writePull(p: number, soltar = false) {
  const el = pullInd.value
  if (!el) return
  el.style.transition = soltar && !isSoft() ? 'transform 0.25s var(--ease-out), opacity 0.25s var(--ease-out)' : ''
  el.style.transform = `translate(-50%, ${p - 28}px) rotate(${p * 4}deg)`
  el.style.opacity = String(Math.min(1, p / 60))
}
function onTouchStart(e: TouchEvent) {
  startY = scroller.value && scroller.value.scrollTop <= 0 ? e.touches[0].clientY : null
  pullDist = 0
  if (startY !== null) writePull(0)
}
function onTouchMove(e: TouchEvent) {
  if (startY === null) return
  const dy = e.touches[0].clientY - startY
  pullDist = dy > 0 ? Math.min(90, dy * 0.45) : 0
  writePull(pullDist)
}
function onTouchEnd() {
  if (startY !== null && pullDist >= 60) refrescar()
  startY = null
  pullDist = 0
  writePull(0, true)
}

// Entrada de la vista: cascada en orden de lectura (primero lo que necesita algo).
watch(
  () => [mrs.loaded, mrs.filtro, props.visible] as const,
  async ([loaded, , visible]) => {
    if (!loaded || !visible || isSoft()) return
    await nextTick()
    animateViewEnter(gsap, run, lista()?.querySelectorAll(':scope > li'), isSoft(), { stagger: 0.035 })
  },
)

// Cambios de grupo: foto antes de que Vue mueva las filas, FLIP después.
let foto: Flip.FlipState | null = null
watch(orden, () => {
  const ul = lista()
  foto = !isSoft() && props.visible && ul ? Flip.getState(ul.querySelectorAll(':scope > li')) : null
}, { flush: 'pre' })
watch(orden, () => {
  const f = foto
  foto = null
  const ul = lista()
  if (!f || !ul) return
  run(() =>
    Flip.from(f, {
      targets: ul.querySelectorAll(':scope > li:not(.saliendo)'),
      duration: 0.55,
      ease: 'orq.spring',
      clearProps: 'transform',
    }),
  )
}, { flush: 'post' })

function onEnter(el: Element, done: () => void) {
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.12, onComplete: done }))
  run(() =>
    gsap.fromTo(
      el,
      { height: 0, paddingTop: 0, paddingBottom: 0, opacity: 0 },
      { height: 'auto', paddingTop: 4, paddingBottom: 4, opacity: 1, duration: 0.32, ease: 'power3.out', clearProps: 'height,paddingTop,paddingBottom,opacity', onComplete: done },
    ),
  )
}
function onLeave(el: Element, done: () => void) {
  el.classList.add('saliendo')
  if (isSoft()) return void run(() => gsap.to(el, { opacity: 0, duration: 0.12, onComplete: done }))
  run(() => gsap.to(el, { height: 0, paddingTop: 0, paddingBottom: 0, opacity: 0, duration: 0.22, ease: 'power2.in', onComplete: done }))
}

// Llegada desde un aviso o un link: mostrar la fila (aunque esté filtrada o en pausa) y llevarla a la vista.
watch(
  () => [mrs.resaltado, mrs.loaded, props.visible] as const,
  async ([ref, loaded, visible]) => {
    if (!ref || !loaded || !visible) return
    const m = mrs.items.find((x) => x.ref === ref)
    if (!m) return
    if (m.pausado) pausaAbierta.value = true
    else if (mrs.filtro !== 'todos' && mrs.filtro !== m.rol) mrs.filtro = 'todos'
    await nextTick()
    await nextTick()
    const el = scroller.value?.querySelector(`[data-ref="${ref}"]`)
    el?.scrollIntoView({ block: 'center', behavior: isSoft() ? 'auto' : 'smooth' })
  },
)
</script>

<template>
  <ViewFrame
    class="mrs"
    :aria-label="t('cambios.mrs.aria')"
    :title="t('cambios.mrs.titulo')"
    :subtitle="actualizado ? t('cambios.mrs.actualizado', { cuando: actualizado }) : mrs.loaded ? '' : t('cambios.mrs.leyendoGitlab')"
  >
    <template #actions>
      <button type="button" class="btn btn-ghost btn-icon" :class="{ spinning: mrs.refreshing }" :aria-label="t('cambios.mrs.actualizar')" :disabled="mrs.refreshing" @click="refrescar"><Icon name="refresh" :size="16" /></button>
      <button type="button" class="btn btn-primary" @click="nuevo()"><Icon name="plus" :size="16" /> {{ t('cambios.mrs.nuevo') }}</button>
    </template>
    <template #toolbar>
      <SegControl v-model="mrs.filtro" class="seg" :options="filtros" :label="t('cambios.mrs.filtrar')" />
    </template>

    <div
      ref="scroller"
      class="scroll"
      @touchstart.passive="onTouchStart"
      @touchmove.passive="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchEnd"
    >
      <div class="pull" aria-hidden="true">
        <span ref="pullInd" class="pull-ind"><Icon name="refresh" :size="16" /></span>
      </div>
      <i v-if="mrs.refreshing" class="ui-refresh-bar" aria-hidden="true" />

      <div class="view-wrap col">
        <InlineAlert v-if="!mrs.disponible" tone="soft">{{ t('cambios.mrs.sinGlab') }}</InlineAlert>
        <InlineAlert v-else-if="mrs.error">
          {{ mrs.error }}
          <template #action><button type="button" class="btn btn-link" @click="refrescar">{{ t('cambios.mrs.reintentar') }}</button></template>
        </InlineAlert>

        <SkeletonList v-if="!mrs.loaded && mrs.disponible && !mrs.error" variant="card" :rows="2" />

        <TransitionGroup v-if="mrs.loaded" :key="mrs.filtro" tag="ul" class="bandeja" :css="false" @enter="onEnter" @leave="onLeave">
          <li
            v-for="l in lineas"
            :key="l.key"
            :class="['ln', l.tipo, { vacio: (l.tipo === 'grupo' && l.grupo === 'camino' && !l.n) || l.tipo === 'quieto' }]"
            :data-ref="l.tipo === 'mr' ? l.m.ref : undefined"
            :data-grupo="l.tipo === 'aldia' ? 'necesita' : l.tipo === 'quieto' ? 'camino' : l.grupo"
          >
            <h2 v-if="l.tipo === 'grupo'" class="gh" :class="l.grupo">
              {{ l.titulo }}
              <span class="gh-n mono" :class="{ hay: l.grupo === 'necesita' && l.n > 0 }"><RollingNumber :value="l.n" /></span>
            </h2>
            <p v-else-if="l.tipo === 'aldia'" class="aldia"><Icon name="check" :size="13" /> {{ t('cambios.mrs.aldia') }}</p>
            <p v-else-if="l.tipo === 'quieto'" class="quieto">{{ t('cambios.mrs.quieto') }}</p>
            <MrFila v-else :m="l.m" :now="now" :sesion="sesionDe(l.m.ref)" :resaltado="mrs.resaltado === l.m.ref" @reviewers="reviewersDe = $event" />
          </li>
        </TransitionGroup>

        <MrPausados v-model:open="pausaAbierta" :items="enPausa" :now="now" :sesion-de="sesionDe" :resaltado="mrs.resaltado" @reviewers="reviewersDe = $event" />

        <EmptyState v-if="mrs.loaded && !visibles.length && !mrs.error" icon="merge">{{ vacioMsg }}</EmptyState>

        <div v-if="mrs.loaded && mrs.habilitado" class="vigilar">
          <SwitchFila
            :on="mrs.vigilar"
            :label="t('cambios.mrs.vigilar')"
            :hint="t('cambios.mrs.vigilarHint')"
            @cambiar="(on) => void ponerVigilar(on)"
          />
          <p v-if="mrs.ajusteErr" class="ajuste-err" role="alert">{{ mrs.ajusteErr }}</p>
        </div>
      </div>
    </div>

    <MrPinSheet />
    <MrReviewersSheet :mr-ref="reviewersDe" @close="reviewersDe = null" />
    <MrCreateSheet :open="crear" :session-id="crearSesion" @close="crear = false" />
  </ViewFrame>
</template>

<style scoped>
.mrs { position: relative; overflow: hidden; --view-max: 920px; }
.mrs :deep(.vf-body) { padding: 0; gap: 0; overflow: hidden; }
.scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--view-pad-top) var(--gutter-end) calc(16px + env(safe-area-inset-bottom)) var(--gutter);
  scrollbar-gutter: stable;
}
.col { display: flex; flex-direction: column; gap: var(--view-body-gap); min-height: 100%; }
.pull { position: relative; height: 0; margin: -8px 0 0; color: var(--accent); }
.pull-ind { position: absolute; top: 0; left: 50%; display: grid; place-items: center; width: 28px; height: 28px; opacity: 0; transform: translate(-50%, -28px); will-change: transform; pointer-events: none; }
.seg { width: 100%; min-width: 0; }
@media (min-width: 768px) { .seg { max-width: 480px; } }

.bandeja { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); }
.ln { padding-block: 4px; min-width: 0; }
.ln.grupo { padding: 6px 2px 4px; }
.ln.grupo:not(:first-child) { padding-top: 22px; }
.gh { margin: 0; display: flex; align-items: center; gap: 8px; font-size: var(--t-sm); font-weight: 620; letter-spacing: 0.01em; color: var(--text-3); }
.gh-n { display: inline-grid; place-items: center; min-width: 20px; height: 18px; padding: 0 6px; border-radius: var(--r-pill); font-size: var(--t-xs); font-weight: 600; color: var(--text-3); background: var(--surface-2); transition: color 0.25s var(--ease-out), background-color 0.25s var(--ease-out); }
.gh-n.hay { color: var(--danger); background: var(--danger-soft); }
.aldia { margin: 0; display: flex; align-items: center; gap: 7px; padding: 10px 14px; border-radius: var(--r-lg); font-size: var(--t-md); color: var(--text-3); background: var(--st-done-soft); }
.aldia :deep(svg) { flex: none; color: var(--st-done); }

.quieto { margin: 0; padding: 10px 14px; border-radius: var(--r-lg); font-size: var(--t-md); color: var(--text-4); border: 1px solid var(--line); }
/* Angosta: una sola columna; En camino vacío no ocupa lugar. */
@media (max-width: 1279px) {
  .ln.vacio { display: none; }
}
/* Ancha: los dos grupos lado a lado, en la misma lista para que una fila que cambia de grupo cruce de columna. */
@media (min-width: 1280px) {
  .mrs { --view-max: 1360px; }
  .bandeja { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-flow: row dense; column-gap: 20px; align-items: start; }
  .ln[data-grupo='necesita'] { grid-column: 1; }
  .ln[data-grupo='camino'] { grid-column: 2; }
  .ln.grupo:not(:first-child) { padding-top: 6px; }
}

.vigilar { margin-top: auto; padding-top: 8px; border-top: 1px solid var(--line); }
.ajuste-err { margin: 0; font-size: var(--t-sm); color: var(--danger); }
.col > .empty { margin-block: auto; }
@media (min-width: 1024px) {
  .pull { display: none; }
  .scroll { padding-bottom: calc(24px + env(safe-area-inset-bottom)); }
}
</style>
