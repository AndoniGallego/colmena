<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import type { Despertador } from '../api/despertadoresApi'
import type { Mr } from '../api/mrsApi'
import { t } from '../i18n'
import { chips, textoSugerido, disparoDe, estadoDespertador, vivo, type ChipId, type Fin } from '../lib/despertadores'
import { useFocusTrap } from '../lib/focusTrap'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { gsap, isSoft, useGsap } from '../motion'
import { cancelarDespertador, cerrarDespertar, delaSesion, dz, programar } from '../state/despertadores'
import { opcionesFin } from '../state/despertadoresFin'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'

const { run } = useGsap()
const uid = useId()
const tituloId = `dsp-title-${uid}`
const panel = ref<HTMLElement | null>(null)
const chipsEl = ref<HTMLElement | null>(null)
const open = computed(() => dz.open)

const chip = ref<ChipId | null>(null)
const hora = ref('')
const fin = ref<Fin | null>(null)
const texto = ref(textoSugerido())
const listo = ref(false)
let listoTimer: ReturnType<typeof setTimeout> | undefined

const lista = computed(() => delaSesion())
// Los MRs se piden recién al abrir: el estado de MRs no se carga con el tablero.
const mrItems = shallowRef<Mr[]>([])
const fines = computed(() => (chip.value === 'fin' ? opcionesFin(dz.pane, mrItems.value) : { sesiones: [], mrs: [] }))
const disparo = computed(() => disparoDe({ chip: chip.value, hora: hora.value, fin: fin.value }))
const puede = computed(() => !!disparo.value && !!texto.value.trim() && !dz.busy)

watch(open, (o) => {
  if (!o) return
  chip.value = null
  hora.value = ''
  fin.value = null
  texto.value = textoSugerido()
  listo.value = false
  void import('../state/mrs').then((m) => (mrItems.value = m.mrs.items)).catch(() => undefined)
})

function elegir(id: ChipId) {
  chip.value = id
  if (id !== 'fin') fin.value = null
}

/** Flechas dentro del grupo de chips: mueven la selección como en un radio nativo. */
function onChipsKey(e: KeyboardEvent) {
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const todos = chips()
  const i = todos.findIndex((c) => c.id === chip.value)
  const n = todos[(i + dir + todos.length) % todos.length]
  elegir(n.id)
  void nextTick(() => chipsEl.value?.querySelector<HTMLElement>(`[data-chip="${n.id}"]`)?.focus())
}

const esFin = (tipo: Fin['tipo'], id: string) => fin.value?.tipo === tipo && fin.value.id === id

async function enviar() {
  if (!puede.value) return
  const ok = await programar(texto.value, disparo.value)
  if (!ok) return
  chip.value = null
  hora.value = ''
  fin.value = null
  listo.value = true
  clearTimeout(listoTimer)
  listoTimer = setTimeout(() => (listo.value = false), 1600)
}
onBeforeUnmount(() => clearTimeout(listoTimer))

const ariaCancelar = (d: Despertador) =>
  d.vence ? t('hojas.despertar.cancelarDeLas', { cuando: d.cuando_texto }) : t('hojas.despertar.cancelarElDespertador', { cuando: d.cuando_texto || '' }).trim()

const { onKeydown } = useFocusTrap(panel, open, { onEscape: cerrarDespertar, initial: () => panel.value })
useSheetSwipe(panel, cerrarDespertar)

const sheetLayout = () => window.matchMedia('(max-width: 639px)').matches
function onEnter(el: Element, done: () => void) {
  const back = el.querySelector('.sheet-scrim')
  const card = el.querySelector('.dsp-panel')
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(back, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' }, 0)
    if (sheetLayout()) tl.fromTo(card, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' }, 0)
    else tl.fromTo(card, { y: 24, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.55, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  const card = el.querySelector('.dsp-panel')
  if (isSoft()) return void run(() => gsap.to(el, { opacity: 0, duration: 0.15, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.to(el.querySelector('.sheet-scrim'), { opacity: 0, duration: 0.22 }, 0)
    if (sheetLayout()) tl.to(card, { yPercent: 100, duration: 0.3, ease: 'power3.in' }, 0)
    else tl.to(card, { y: 14, scale: 0.97, opacity: 0, duration: 0.22, ease: 'power2.in' }, 0)
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" @enter="onEnter" @leave="onLeave">
      <div v-if="open" class="sheet-root dsp" @keydown="onKeydown">
        <div class="sheet-scrim" @click="cerrarDespertar" />
        <section ref="panel" class="sheet-panel dsp-panel" role="dialog" aria-modal="true" :aria-labelledby="tituloId" tabindex="-1">
          <i class="sheet-grip" aria-hidden="true" />
          <div class="sheet-stagger">
            <h2 :id="tituloId" class="sheet-title tit"><Icon name="clock" :size="18" />{{ t('hojas.despertar.titulo', { nombre: dz.nombre }) }}</h2>

            <div class="bloque">
              <span :id="`${tituloId}-cuando`" class="lbl">{{ t('hojas.despertar.cuando') }}</span>
              <div
                ref="chipsEl"
                class="chips"
                role="radiogroup"
                :aria-labelledby="`${tituloId}-cuando`"
                @keydown="onChipsKey"
              >
                <button
                  v-for="(c, i) in chips()"
                  :key="c.id"
                  type="button"
                  class="chip"
                  role="radio"
                  :data-chip="c.id"
                  :aria-checked="chip === c.id"
                  :tabindex="chip === c.id || (!chip && i === 0) ? 0 : -1"
                  @click="elegir(c.id)"
                >{{ c.label }}</button>
              </div>
            </div>

            <label v-if="chip === 'hora'" class="bloque">
              <span class="lbl">{{ t('hojas.despertar.hora') }}</span>
              <input v-model="hora" type="time" class="in hora" required />
            </label>

            <div v-if="chip === 'fin'" class="bloque">
              <span class="lbl">{{ t('hojas.despertar.chipFin') }}</span>
              <ul v-if="fines.sesiones.length || fines.mrs.length" class="fines" role="radiogroup" :aria-label="t('hojas.despertar.queTermine')">
                <li v-for="s in fines.sesiones" :key="`s-${s.id}`">
                  <button type="button" class="fin" role="radio" :aria-checked="esFin('sesion', s.id)" @click="fin = { tipo: 'sesion', id: s.id, nombre: s.nombre }">
                    <Icon name="terminal" :size="14" /><span class="fin-nom">{{ s.nombre }}</span>
                  </button>
                </li>
                <li v-for="m in fines.mrs" :key="`m-${m.id}`">
                  <button type="button" class="fin" role="radio" :aria-checked="esFin('mr', m.id)" @click="fin = { tipo: 'mr', id: m.id, nombre: m.nombre }">
                    <Icon name="merge" :size="14" /><span class="fin-nom">{{ t('hojas.despertar.pipeline', { nombre: m.nombre }) }}</span>
                  </button>
                </li>
              </ul>
              <p v-else class="vacio">{{ t('hojas.despertar.nadaParaEsperar') }}</p>
            </div>

            <label class="bloque">
              <span class="lbl">{{ t('hojas.despertar.mensaje') }}</span>
              <textarea v-model="texto" class="in msg" rows="3" maxlength="3800" />
            </label>

            <InlineAlert v-if="dz.error">{{ dz.error }}</InlineAlert>

            <div class="sheet-actions">
              <button type="button" class="btn btn-primary" :disabled="!puede" @click="enviar">
                <Icon v-if="listo" name="check" :size="15" />{{ dz.busy ? t('hojas.despertar.programando') : listo ? t('hojas.despertar.programado') : t('hojas.despertar.programar') }}
              </button>
              <button type="button" class="btn btn-ghost" @click="cerrarDespertar">{{ t('comun.cerrar') }}</button>
            </div>
            <p class="sr" aria-live="polite">{{ listo ? t('hojas.despertar.despertadorProgramado') : '' }}</p>

            <div class="bloque">
              <span class="lbl">{{ t('hojas.despertar.deEstaSesion') }}</span>
              <ul v-if="lista.length" class="lista">
                <li v-for="d in lista" :key="d.id" class="item" :class="{ apagado: !vivo(d) }">
                  <span class="cuando mono">{{ d.cuando_texto || '—' }}</span>
                  <span class="txt">{{ d.texto }}</span>
                  <span class="est" :data-st="d.estado">{{ estadoDespertador(d.estado) }}<template v-if="d.origen !== 'ando'"> · {{ t('hojas.despertar.pedidoPor', { origen: d.origen }) }}</template></span>
                  <button v-if="vivo(d)" type="button" class="cancel" :aria-label="ariaCancelar(d)" @click="cancelarDespertador(d.id)">{{ t('comun.cancelar') }}</button>
                </li>
              </ul>
              <p v-else class="vacio">{{ t('hojas.despertar.ninguno') }}</p>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.dsp { z-index: var(--z-hoja); }
.dsp-panel { outline: none; }
.tit { display: flex; align-items: center; gap: 8px; }
.tit :deep(svg) { flex: none; color: var(--accent); }
.bloque { display: grid; gap: 6px; min-width: 0; }
.lbl { font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
.chips {
  display: flex;
  gap: 6px;
  margin: 0 -18px;
  padding: 2px 18px;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  touch-action: pan-x;
}
.chips::-webkit-scrollbar { display: none; }
.chip {
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text-2);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
  touch-action: manipulation;
  transition: background 0.2s, color 0.2s, box-shadow 0.2s, scale 0.15s ease-out;
}
.chip[aria-checked='true'] { color: var(--accent-fill-ink); background: var(--accent-fill); box-shadow: var(--sombra-aro-fill); }
.chip:active { scale: var(--press-scale); }
.chip:focus-visible,
.fin:focus-visible,
.cancel:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.in {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: var(--r-md);
  font: inherit;
  font-size: 16px;
  color: var(--text);
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  outline: none;
}
.in:focus { border-color: var(--accent); box-shadow: var(--sombra-foco); }
.hora { min-height: 44px; max-width: 160px; font-variant-numeric: tabular-nums; }
.msg { min-height: 84px; line-height: 1.4; resize: vertical; }
.fines { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: min(32dvh, 240px); overflow-y: auto; overscroll-behavior: contain; }
.fin {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: var(--r-md);
  text-align: left;
  font-size: var(--t-md);
  color: var(--text-2);
  background: var(--bg-2);
  border: 1px solid var(--line);
  touch-action: manipulation;
  transition: background 0.2s, border-color 0.2s;
}
.fin :deep(svg) { flex: none; color: var(--text-3); }
.fin[aria-checked='true'] { color: var(--text); border-color: var(--accent-line); background: var(--accent-soft); }
.fin[aria-checked='true'] :deep(svg) { color: var(--accent); }
.fin-nom { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vacio { margin: 0; font-size: var(--t-md); color: var(--text-4); }
.lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas: 'cuando txt cancel' 'cuando est cancel';
  align-items: center;
  gap: 2px 10px;
  padding: 8px 4px 8px 12px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
}
.item.apagado { background: transparent; }
.item.apagado .cuando,
.item.apagado .txt { color: var(--text-4); }
.cuando { grid-area: cuando; font-size: var(--t-md); font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; max-width: 9em; overflow-wrap: anywhere; }
.txt { grid-area: txt; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-md); color: var(--text-2); }
.est { grid-area: est; font-size: var(--t-xs); color: var(--text-4); }
.est[data-st='pendiente'],
.est[data-st='por_entregar'] { color: var(--accent); }
.cancel {
  grid-area: cancel;
  min-height: 44px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--danger);
  touch-action: manipulation;
  transition: background 0.2s;
}
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; margin: 0; }
@media (hover: hover) and (pointer: fine) {
  .chip:hover:not([aria-checked='true']) { color: var(--text); }
  .fin:hover { background: var(--surface-hover); }
  .cancel:hover { background: var(--danger-soft); }
}
@media (min-width: 640px) {
  .chips { margin: 0; padding: 2px 0; flex-wrap: wrap; overflow: visible; }
}
@media (prefers-reduced-motion: reduce) {
  .chip { transition: background 0.2s, color 0.2s; }
}
</style>
