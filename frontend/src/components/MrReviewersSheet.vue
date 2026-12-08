<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import type { MrPersona } from '../api/mrsApi'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { elegidosDesdeReviewers, reviewersParaGuardar } from '../lib/mrReviewers'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { gsap, haptic, isSoft, useGsap } from '../motion'
import { cambiarReviewers, mrDeRef, mrs, mrsApi } from '../state/mrs'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'

const props = defineProps<{ mrRef: string | null }>()
const emit = defineEmits<{ close: [] }>()

const { run } = useGsap()
const tituloId = `rv-title-${useId()}`
const panel = ref<HTMLElement | null>(null)
const cancelBtn = ref<HTMLButtonElement | null>(null)
const open = computed(() => !!props.mrRef)
const mr = computed(() => (props.mrRef ? mrDeRef(props.mrRef) : null))

// El equipo se pide recién al abrir: leerlo con el listado recorría los repos locales de más.
const equipo = ref<MrPersona[]>([])
const equipoListo = ref(false)
const cargando = ref(false)
const errEquipo = ref('')
const elegidos = ref(new Set<string>())
const guardando = ref(false)
const err = ref('')

async function cargarEquipo() {
  if (equipoListo.value || cargando.value) return
  cargando.value = true
  errEquipo.value = ''
  try {
    equipo.value = (await mrsApi().opciones()).equipo ?? []
    equipoListo.value = true
  } catch {
    errEquipo.value = t('cambios.mrs.rev.errEquipo')
  } finally {
    cargando.value = false
  }
  if (mr.value) elegidos.value = elegidosDesdeReviewers(mr.value.reviewers, equipo.value)
}

watch(open, (si) => {
  if (!si) return
  err.value = ''
  guardando.value = false
  elegidos.value = elegidosDesdeReviewers(mr.value?.reviewers ?? [], equipo.value)
  void cargarEquipo()
})

const lista = computed(() => reviewersParaGuardar(equipo.value, elegidos.value, equipoListo.value))
const cambio = computed(() => {
  if (!lista.value || !mr.value) return false
  const antes = elegidosDesdeReviewers(mr.value.reviewers, equipo.value)
  return lista.value.length !== antes.size || lista.value.some((u) => !antes.has(u))
})

function alternar(u: string) {
  haptic(4)
  const s = new Set(elegidos.value)
  if (s.has(u)) s.delete(u)
  else s.add(u)
  elegidos.value = s
}

async function guardar() {
  if (!props.mrRef || !lista.value || guardando.value) return
  guardando.value = true
  err.value = ''
  const ref = props.mrRef
  const ok = await cambiarReviewers(ref, lista.value)
  guardando.value = false
  if (ok) return emit('close')
  err.value = mrs.errFila[ref] || t('cambios.mrs.rev.errGuardar')
}

function cerrar() {
  emit('close')
}

const { onKeydown } = useFocusTrap(panel, open, { onEscape: cerrar, initial: () => cancelBtn.value ?? panel.value })
useSheetSwipe(panel, cerrar)

const sheetLayout = () => window.matchMedia('(max-width: 639px)').matches

function onEnter(el: Element, done: () => void) {
  const card = el.querySelector('.rv-panel')
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.12, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(el.querySelector('.sheet-scrim'), { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' }, 0)
    if (sheetLayout()) tl.fromTo(card, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' }, 0)
    else tl.fromTo(card, { y: 24, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.55, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  const card = el.querySelector('.rv-panel')
  if (isSoft()) return void run(() => gsap.to(el, { opacity: 0, duration: 0.12, onComplete: done }))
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
      <div v-if="open" class="sheet-root rv" @keydown="onKeydown">
        <div class="sheet-scrim" @click="cerrar" />
        <section ref="panel" class="sheet-panel rv-panel" role="dialog" aria-modal="true" :aria-labelledby="tituloId" tabindex="-1">
          <i class="sheet-grip" aria-hidden="true" />
          <div class="sheet-stagger">
            <h2 :id="tituloId" class="sheet-title">{{ t('cambios.mrs.rev.titulo') }} <span class="mono">!{{ mr?.iid }}</span></h2>
            <p class="note">{{ t('cambios.mrs.rev.nota') }}</p>
            <div v-if="cargando && !equipoListo" class="chips" aria-busy="true">
              <i v-for="n in 4" :key="n" class="chip esq" aria-hidden="true" />
            </div>
            <div v-else-if="equipo.length" class="chips" role="group" :aria-label="t('cambios.mrs.rev.equipo')">
              <button
                v-for="e in equipo"
                :key="e.username"
                type="button"
                class="chip hit"
                :class="{ on: elegidos.has(e.username) }"
                :aria-pressed="elegidos.has(e.username)"
                @click="alternar(e.username)"
              >
                <span class="tilde" aria-hidden="true"><Icon name="check" :size="12" /></span>
                {{ e.nombre || e.username }}
              </button>
            </div>
            <p v-else-if="equipoListo" class="note">{{ t('cambios.mrs.rev.sinEquipo') }}</p>
            <InlineAlert v-if="errEquipo">
              {{ errEquipo }}
              <template #action><button type="button" class="btn btn-link" @click="cargarEquipo">{{ t('cambios.mrs.reintentar') }}</button></template>
            </InlineAlert>
            <InlineAlert v-if="err">{{ err }}</InlineAlert>
            <div class="sheet-actions">
              <button ref="cancelBtn" type="button" class="btn btn-ghost" @click="cerrar">{{ t('comun.cancelar') }}</button>
              <button type="button" class="btn btn-primary" :disabled="!cambio || guardando" @click="guardar">
                <span v-if="guardando" class="spin" aria-hidden="true" />
                {{ lista && !lista.length && cambio ? t('cambios.mrs.rev.dejarSin') : t('comun.guardar') }}
              </button>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.rv { z-index: var(--z-hoja); }
.rv-panel { outline: none; }
.note { margin: 0; font-size: var(--t-md); line-height: 1.5; color: var(--text-3); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; max-height: min(48vh, 360px); overflow-y: auto; overscroll-behavior: contain; padding: 2px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 34px;
  min-width: 72px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  font-size: var(--t-md);
  font-weight: 540;
  color: var(--text-2);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
  transition: background-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.25s var(--ease-out), scale 0.3s var(--spring);
}
.chip:hover { color: var(--text); }
.chip:active { scale: var(--press-scale); }
.chip.on { color: var(--accent); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.tilde { display: inline-grid; width: 0; overflow: hidden; opacity: 0; transition: width 0.25s var(--spring), opacity 0.2s var(--ease-out); }
.chip.on .tilde { width: 14px; opacity: 1; }
i.esq { width: 96px; box-shadow: none; animation: ui-pulse 1.4s ease-in-out infinite; }
:root[data-motion='soft'] .tilde { transition: opacity 0.12s; }
:root[data-motion='soft'] i.esq { animation: none; }
@media (prefers-reduced-motion: reduce) { .tilde { transition: opacity 0.12s; } i.esq { animation: none; } }
</style>
