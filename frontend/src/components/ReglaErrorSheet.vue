<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { gsap, isSoft, useGsap } from '../motion'
import { aprobarRegla, cerrarReglaError, edicionValida, lineasDe, MAX_LINEAS_REGLA, rz } from '../state/reglaError'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'

const { run } = useGsap()
const tituloId = `rge-title-${useId()}`
const panel = ref<HTMLElement | null>(null)
const open = computed(() => rz.open)
const p = computed(() => rz.propuesta)
const valida = computed(() => !!p.value && edicionValida(p.value.tipo, rz.edicion) && !rz.guardando)
const lineas = computed(() => lineasDe(rz.edicion.texto))

const { onKeydown } = useFocusTrap(panel, open, { onEscape: () => cerrarReglaError(true), initial: () => panel.value })
useSheetSwipe(panel, () => cerrarReglaError(true))

const sheetLayout = () => window.matchMedia('(max-width: 639px)').matches
function onEnter(el: Element, done: () => void) {
  const back = el.querySelector('.sheet-scrim')
  const card = el.querySelector('.rge-panel')
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(back, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' }, 0)
    if (sheetLayout()) tl.fromTo(card, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' }, 0)
    else tl.fromTo(card, { y: 24, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.55, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  const card = el.querySelector('.rge-panel')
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
      <div v-if="open" class="sheet-root rge" @keydown="onKeydown">
        <div class="sheet-scrim" @click="cerrarReglaError(true)" />
        <section ref="panel" class="sheet-panel rge-panel" role="dialog" aria-modal="true" :aria-labelledby="tituloId" tabindex="-1">
          <i class="sheet-grip" aria-hidden="true" />
          <div class="sheet-stagger">
            <h2 :id="tituloId" class="sheet-title tit"><Icon name="warn" :size="18" />{{ t('hojas.reglaError.titulo') }}</h2>

            <p v-if="rz.cargando" class="nota" role="status">{{ t('hojas.reglaError.armando') }}</p>

            <template v-if="p">
              <p class="nota">
                <span class="tipo">{{ p.tipo === 'gancho' ? t('hojas.reglaError.tipoGancho') : t('hojas.reglaError.tipoRegla') }}</span>
                {{ t('hojas.reglaError.aviso') }}
              </p>
              <label class="campo">
                <span>{{ t('hojas.reglaError.campoTitulo') }}</span>
                <input v-model="rz.edicion.titulo" type="text" maxlength="80" autocomplete="off" spellcheck="false" />
              </label>
              <label v-if="p.tipo === 'regla'" class="campo">
                <span>{{ t('hojas.reglaError.campoTexto') }}</span>
                <textarea v-model="rz.edicion.texto" rows="4" maxlength="2000" />
                <small :class="{ mal: lineas > MAX_LINEAS_REGLA }">{{ t('hojas.reglaError.lineas', { n: lineas, max: MAX_LINEAS_REGLA }) }}</small>
              </label>
              <template v-else>
                <label class="campo">
                  <span>{{ t('hojas.reglaError.campoPatron') }}</span>
                  <input v-model="rz.edicion.patron" type="text" maxlength="160" autocomplete="off" autocapitalize="off" spellcheck="false" class="mono" />
                </label>
                <label class="campo">
                  <span>{{ t('hojas.reglaError.campoMensaje') }}</span>
                  <input v-model="rz.edicion.mensaje" type="text" maxlength="200" autocomplete="off" />
                </label>
              </template>
              <fieldset v-if="p.tipo === 'regla'" class="destino">
                <legend>{{ t('hojas.reglaError.destino') }}</legend>
                <label><input v-model="rz.edicion.destino" type="radio" value="kit" />{{ t('hojas.reglaError.destinoKit') }}</label>
                <label :class="{ apagado: !p.tiene_repo }"><input v-model="rz.edicion.destino" type="radio" value="repo" :disabled="!p.tiene_repo" />{{ t('hojas.reglaError.destinoRepo') }}</label>
              </fieldset>
            </template>

            <p v-if="rz.guardado" class="nota ok" role="status">{{ t('hojas.reglaError.guardado', { archivo: rz.guardado }) }}</p>
            <InlineAlert v-if="rz.error">{{ rz.error }}</InlineAlert>

            <div class="sheet-actions">
              <button v-if="p" type="button" class="btn btn-primary" :disabled="!valida" @click="aprobarRegla">{{ t('hojas.reglaError.aprobar') }}</button>
              <button v-if="p" type="button" class="btn btn-ghost" @click="cerrarReglaError(true)">{{ t('hojas.reglaError.rechazar') }}</button>
              <button v-else type="button" class="btn btn-ghost" @click="cerrarReglaError()">{{ t('comun.cerrar') }}</button>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.rge { z-index: calc(var(--z-hoja) + 1); }
.rge-panel { outline: none; max-height: 92dvh; overflow-y: auto; overscroll-behavior: contain; }
.tit { display: flex; align-items: center; gap: 8px; }
.tit :deep(svg) { flex: none; color: var(--accent); }
.nota { margin: 0; font-size: var(--t-md); color: var(--text-3); overflow-wrap: anywhere; }
.nota.ok { color: var(--text-2); }
.tipo { font-weight: 600; color: var(--accent); margin-right: 6px; }
.campo { display: grid; gap: 4px; margin-top: 10px; min-width: 0; }
.campo > span { font-size: var(--t-sm); color: var(--text-3); }
.campo small { font-size: var(--t-sm); color: var(--text-4); font-variant-numeric: tabular-nums; }
.campo small.mal { color: var(--danger); }
/* 16px: con menos, Safari hace zoom al enfocar. */
.campo input, .campo textarea {
  font: inherit;
  font-size: 16px;
  min-height: 44px;
  padding: 8px 10px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  color: var(--text);
  box-shadow: var(--sombra-aro);
  border: 0;
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
}
.campo input.mono { font-family: var(--font-mono, ui-monospace, monospace); }
.campo input:focus-visible, .campo textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.destino { border: 0; margin: 10px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; }
.destino legend { font-size: var(--t-sm); color: var(--text-3); padding: 0; margin-bottom: 4px; }
.destino label { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; font-size: var(--t-md); color: var(--text-2); touch-action: manipulation; }
.destino label.apagado { color: var(--text-4); }
</style>
