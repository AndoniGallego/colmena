<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { gsap, isSoft, useGsap } from '../motion'
import { proponerRegla } from '../state/reglaError'
import { borrarProblema, cerrarProblemas, delFiltro, limpiarVistos, marcarTodosVistos, marcarVisto, pz } from '../state/problemas'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'

const { run } = useGsap()
const tituloId = `prb-title-${useId()}`
const panel = ref<HTMLElement | null>(null)
const open = computed(() => pz.open)
const lista = computed(() => delFiltro())
const titulo = computed(() => {
  const uno = pz.pane ? pz.items.find((p) => p.sesion_id === pz.pane) : null
  return uno ? t('hojas.problemas.tituloSesion', { nombre: uno.nombre }) : t('hojas.problemas.titulo')
})
const hayVistos = computed(() => lista.value.some((p) => p.visto))
const haySinVer = computed(() => lista.value.some((p) => !p.visto))

const { onKeydown } = useFocusTrap(panel, open, { onEscape: cerrarProblemas, initial: () => panel.value })
useSheetSwipe(panel, cerrarProblemas)

const sheetLayout = () => window.matchMedia('(max-width: 639px)').matches
function onEnter(el: Element, done: () => void) {
  const back = el.querySelector('.sheet-scrim')
  const card = el.querySelector('.prb-panel')
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(back, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' }, 0)
    if (sheetLayout()) tl.fromTo(card, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' }, 0)
    else tl.fromTo(card, { y: 24, scale: 0.96, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.55, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  const card = el.querySelector('.prb-panel')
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
      <div v-if="open" class="sheet-root prb" @keydown="onKeydown">
        <div class="sheet-scrim" @click="cerrarProblemas" />
        <section ref="panel" class="sheet-panel prb-panel" role="dialog" aria-modal="true" :aria-labelledby="tituloId" tabindex="-1">
          <i class="sheet-grip" aria-hidden="true" />
          <div class="sheet-stagger">
            <h2 :id="tituloId" class="sheet-title tit"><Icon name="warn" :size="18" />{{ titulo }}</h2>

            <ul v-if="lista.length" class="lista">
              <li v-for="p in lista" :key="p.id" class="item" :class="{ visto: p.visto }">
                <span class="tipo">{{ t(`hojas.problemas.tipo.${p.tipo}`) }}</span>
                <span class="quien">{{ p.nombre }}<template v-if="p.repeticiones > 1"> · {{ t('hojas.problemas.repetido', { n: p.repeticiones }) }}</template></span>
                <!-- El detalle lo escribió una sesión: interpolación de texto, nunca v-html ni markdown. -->
                <p class="detalle">{{ p.detalle }}</p>
                <span class="acciones">
                  <button v-if="!p.visto" type="button" class="accion" :aria-label="t('hojas.problemas.ariaMarcar', { nombre: p.nombre })" @click="marcarVisto(p.id)">{{ t('hojas.problemas.marcarVisto') }}</button>
                  <button type="button" class="accion" :aria-label="t('hojas.reglaError.ariaBoton', { nombre: p.nombre })" @click="proponerRegla({ origen: 'problema', sesion_id: p.sesion_id, nombre: p.nombre, tipo: p.tipo, detalle: p.detalle })">{{ t('hojas.reglaError.boton') }}</button>
                  <button type="button" class="accion borrar" :aria-label="t('hojas.problemas.ariaBorrar', { nombre: p.nombre })" @click="borrarProblema(p.id)">{{ t('hojas.problemas.borrar') }}</button>
                </span>
              </li>
            </ul>
            <p v-else class="vacio">{{ t('hojas.problemas.vacio') }}</p>

            <InlineAlert v-if="pz.error">{{ pz.error }}</InlineAlert>

            <div class="sheet-actions">
              <button v-if="haySinVer" type="button" class="btn btn-primary" @click="marcarTodosVistos">{{ t('hojas.problemas.marcarTodos') }}</button>
              <button v-if="hayVistos" type="button" class="btn btn-ghost" @click="limpiarVistos">{{ t('hojas.problemas.limpiar') }}</button>
              <button type="button" class="btn btn-ghost" @click="cerrarProblemas">{{ t('comun.cerrar') }}</button>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.prb { z-index: var(--z-hoja); }
.prb-panel { outline: none; }
.tit { display: flex; align-items: center; gap: 8px; }
.tit :deep(svg) { flex: none; color: var(--accent); }
.lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: min(52dvh, 420px); overflow-y: auto; overscroll-behavior: contain; }
.item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 2px 10px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
}
.item.visto { background: transparent; }
.item.visto .detalle { color: var(--text-4); }
.tipo { font-size: var(--t-sm); font-weight: 600; color: var(--accent); }
.quien { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-sm); color: var(--text-3); }
.detalle { grid-column: 1 / -1; margin: 0; font-size: var(--t-md); color: var(--text-2); overflow-wrap: anywhere; white-space: pre-wrap; }
.acciones { grid-column: 1 / -1; display: flex; gap: 4px; justify-content: flex-end; }
.accion {
  min-height: 44px;
  padding: 0 12px;
  border-radius: var(--r-sm);
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--accent);
  touch-action: manipulation;
  transition: background 0.2s;
}
.accion.borrar { color: var(--danger); }
.accion:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.vacio { margin: 0; font-size: var(--t-md); color: var(--text-4); }
@media (hover: hover) and (pointer: fine) {
  .accion:hover { background: var(--surface-hover); }
  .accion.borrar:hover { background: var(--danger-soft); }
}
</style>
