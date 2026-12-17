<script setup lang="ts">
import { t } from '../../i18n'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  altoMax,
  altoCerrado,
  anchoPara,
  anchoVentanaFijo,
  CASCADA_S,
  TOPE_CASCADA_S,
  cuerpoVisible,
  morph,
  pillAbierto,
  RADIO_ABIERTO,
  RADIO_CERRADO,
  superaUmbral,
  tamanoAlCambiarFoco,
  type ModoNotch,
} from '../../lib/notchMovimiento'
import {
  ajustarFormaAVentana,
  encogerFormaAPixeles,
  rectDestinoCentrado,
  rectFormaDesdeCaja,
} from '../../lib/notchFormaPastilla'
import { formaPara, type RectPastillaForma, pasosFinMorph, pasosVentana, ventanaPara } from '../../lib/notchPuente'
import { esCampoTextoNotch } from '../../lib/notchTeclado'
import { puente } from '../../state/notch'
import { gsap, isSoft } from '../../motion'
import { ATRIBUTO_SALIENDO, duracionEnCurso, type MovimientoEnCurso } from '../../lib/notchMovimientoPanel'

const props = defineProps<{
  modo: ModoNotch
  foco: boolean
  brillo?: string | null
  escuchando?: boolean
  /** Con la ventana Reunión guardada en el notch, el puntito vive en su pastilla y no se repite en la cara. */
  ocultarEscucha?: boolean
  /** Cerrado y en orden: un círculo que abraza la colmena (sin texto). */
  circular?: boolean
  /** Etiqueta accesible de la cara (el resumen); sin ella, "Colmena". */
  etiqueta?: string
}>()
const emit = defineEmits<{ alternar: [] }>()

const pill = ref<HTMLElement | null>(null)
const cara = ref<HTMLElement | null>(null)
const cuerpo = ref<HTMLElement | null>(null)
/** Lo fijo de abajo (la barra): fuera del scroll del cuerpo. */
const pie = ref<HTMLElement | null>(null)
const caraInner = ref<HTMLElement | null>(null)
/** El botón de la cara más lo que se le sume al lado (la pastilla de reunión): da el ancho cerrado. */
const caraFila = ref<HTMLElement | null>(null)
const cerrando = ref(false)

let ro: ResizeObserver | undefined
let hoverTween: gsap.core.Tween | null = null
let punteroInicio: { x: number; y: number } | null = null
let arrastrado = false
let arrastreIniciado = false
let ultimoVentana: { ancho: number; alto: number } | null = null

function radioActualDePastilla(el: HTMLElement): number {
  const br = getComputedStyle(el).borderTopLeftRadius
  const n = parseFloat(br)
  return Number.isFinite(n) ? n : RADIO_CERRADO
}

function rectPastillaEnVentana(el: HTMLElement, w: number, h: number, radio: number): RectPastillaForma {
  const r = el.getBoundingClientRect()
  return rectFormaDesdeCaja(r, w, h, radio, window.scrollX, window.scrollY)
}

function rectPastillaDesdeDom(el: HTMLElement, radio: number): RectPastillaForma | null {
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return null
  return rectFormaDesdeCaja(r, r.width, r.height, radio, window.scrollX, window.scrollY)
}

/** Diferencia entre ancho dibujado y ancho CSS (content-box + borde, subpíxeles). */
function extraAnchoRenderPastilla(el: HTMLElement): number {
  const r = el.getBoundingClientRect()
  const cssW = parseFloat(getComputedStyle(el).width)
  if (!Number.isFinite(cssW)) return 0
  return Math.max(0, r.width - cssW)
}

function informarForma(rect: RectPastillaForma) {
  const dpr = window.devicePixelRatio || 1
  const r = encogerFormaAPixeles(ajustarFormaAVentana(rect), dpr)
  puente().forma(r.x, r.y, r.ancho, r.alto, r.radio)
}

function medidas() {
  const caraEl = cara.value
  const inner = caraInner.value
  const cuerpoEl = cuerpo.value
  if (!caraEl || !inner) return null
  const pantallaW = window.screen.availWidth
  const pantallaH = window.screen.availHeight
  const caraW = (caraFila.value ?? inner).offsetWidth
  const caraH = inner.offsetHeight
  const abierto = props.modo !== 'cerrado'
  const cuerpoH = abierto && cuerpoEl ? cuerpoEl.scrollHeight : 0
  const pieH = abierto && pie.value ? pie.value.offsetHeight : 0
  const ancho = anchoPara(props.modo, caraW, pantallaW)
  const bodyPad = abierto ? 12 : 0
  let alto = abierto ? caraH + cuerpoH + pieH + bodyPad : altoCerrado(caraH)
  const max = altoMax(pantallaH)
  if (alto > max) alto = max
  return { ancho, alto, caraH, pieH, max, abierto, cuerpoEl }
}

/**
 * Lo que entra en cascada: los bloques marcados (cabecera, tarjetas, Trabajando, Hoy, barra) o, si el modo no los
 * marca, los hijos del cuerpo. Sin las tarjetas que están saliendo: matarles el tween cortaría su salida.
 */
function renglonesCuerpo(): HTMLElement[] {
  const sinSalida = (els: Element[]) => els.filter((e) => !e.hasAttribute(ATRIBUTO_SALIENDO)) as HTMLElement[]
  const bloques = pill.value ? sinSalida([...pill.value.querySelectorAll('[data-bloque]')]) : []
  if (bloques.length) return bloques
  const el = cuerpo.value
  return el ? sinSalida([...el.children]) : []
}

function prepararRenglonesOcultos() {
  if (isSoft()) return
  const kids = renglonesCuerpo()
  if (!kids.length) return
  gsap.killTweensOf(kids)
  gsap.set(kids, { y: -10, opacity: 0 })
}

function limpiarRenglones() {
  const kids = renglonesCuerpo()
  if (!kids.length) return
  gsap.killTweensOf(kids)
  gsap.set(kids, { clearProps: 'opacity,y' })
}

function fadeOutRenglones() {
  if (isSoft()) return
  const kids = renglonesCuerpo()
  if (!kids.length) return
  gsap.killTweensOf(kids)
  gsap.to(kids, { opacity: 0, duration: 0.15, ease: 'power2.in' })
}

function cascada() {
  if (!cuerpo.value || props.modo === 'cerrado' || isSoft()) return
  const kids = renglonesCuerpo()
  if (!kids.length) return
  gsap.killTweensOf(kids)
  const delay = 0.12
  const stagger = kids.length > 1 ? Math.min(CASCADA_S, (TOPE_CASCADA_S - delay) / (kids.length - 1)) : CASCADA_S
  gsap.fromTo(
    kids,
    { y: -10, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.45,
      stagger,
      delay,
      ease: 'power3.out',
    },
  )
}

function cancelarCierreEnCurso() {
  if (!cerrando.value) return
  if (pill.value) gsap.killTweensOf(pill.value)
  const kids = renglonesCuerpo()
  if (kids.length) gsap.killTweensOf(kids)
  cerrando.value = false
  limpiarRenglones()
}

function aplicar(animarRenglones: boolean, acompanar: MovimientoEnCurso | null = null) {
  const m = medidas()
  if (!m || !pill.value) return
  const { ancho, alto, caraH, pieH, max, abierto, cuerpoEl } = m
  if (cuerpoEl && abierto) {
    const scrollMax = max - caraH - pieH - 12
    cuerpoEl.style.maxHeight = scrollMax > 0 ? `${scrollMax}px` : ''
  } else if (cuerpoEl) {
    cuerpoEl.style.maxHeight = ''
  }

  const anchoVentana = anchoVentanaFijo(window.screen.availWidth)
  const destino = ventanaPara({ ancho: anchoVentana, alto })
  const { antes, despues } = pasosVentana(ultimoVentana, destino)
  const pedirTamano = (v: { ancho: number; alto: number }) => {
    puente().tamano(v.ancho, v.alto, props.foco)
    ultimoVentana = v
  }
  const { duration, ease } = acompanar ?? morph(isSoft())
  const radio = props.modo === 'cerrado' ? RADIO_CERRADO : RADIO_ABIERTO
  const extra = extraAnchoRenderPastilla(pill.value)
  const destRect = rectDestinoCentrado(
    window.innerWidth,
    ancho,
    alto,
    radio,
    extra,
    window.scrollX,
    window.scrollY,
  )

  if (isSoft()) {
    if (antes) pedirTamano(antes)
    gsap.set(pill.value, { width: ancho, height: alto, borderRadius: radio })
    for (const paso of pasosFinMorph(despues)) {
      if (paso === 'forma') informarForma(destRect)
      else if (despues) pedirTamano(despues)
    }
    if (animarRenglones) cascada()
    return
  }

  if (animarRenglones) {
    prepararRenglonesOcultos()
    cascada()
  }

  if (antes) pedirTamano(antes)
  const el = pill.value
  const cur = rectPastillaDesdeDom(el, radioActualDePastilla(el))
  informarForma(formaPara(destRect, cur ?? destRect))
  gsap.to(pill.value, {
    width: ancho,
    height: alto,
    borderRadius: radio,
    duration,
    ease,
    overwrite: 'auto',
    onComplete: () => {
      void nextTick(() => {
        for (const paso of pasosFinMorph(despues)) {
          if (paso === 'forma') informarForma(rectPastillaEnVentana(el, ancho, alto, radio))
          else if (despues) pedirTamano(despues)
        }
      })
    },
  })
}

function aplicarCierre() {
  const m = medidas()
  if (!m || !pill.value) return
  const { ancho, alto, cuerpoEl } = m
  if (cuerpoEl) cuerpoEl.style.maxHeight = ''

  const anchoVentana = anchoVentanaFijo(window.screen.availWidth)
  const destino = ventanaPara({ ancho: anchoVentana, alto })
  const { antes, despues } = pasosVentana(ultimoVentana, destino)
  const pedirTamano = (v: { ancho: number; alto: number }) => {
    puente().tamano(v.ancho, v.alto, props.foco)
    ultimoVentana = v
  }
  const { duration, ease } = morph(isSoft())
  const radio = RADIO_CERRADO
  const extra = extraAnchoRenderPastilla(pill.value)
  const destRect = rectDestinoCentrado(
    window.innerWidth,
    ancho,
    alto,
    radio,
    extra,
    window.scrollX,
    window.scrollY,
  )

  fadeOutRenglones()

  if (isSoft()) {
    if (antes) pedirTamano(antes)
    gsap.set(pill.value, { width: ancho, height: alto, borderRadius: radio })
    for (const paso of pasosFinMorph(despues)) {
      if (paso === 'forma') informarForma(destRect)
      else if (despues) pedirTamano(despues)
    }
    cerrando.value = false
    limpiarRenglones()
    return
  }

  if (antes) pedirTamano(antes)
  const el = pill.value
  const cur = rectPastillaDesdeDom(el, radioActualDePastilla(el))
  informarForma(formaPara(destRect, cur ?? destRect))
  gsap.to(pill.value, {
    width: ancho,
    height: alto,
    borderRadius: radio,
    duration,
    ease,
    overwrite: 'auto',
    onComplete: () => {
      void nextTick(() => {
        for (const paso of pasosFinMorph(despues)) {
          if (paso === 'forma') informarForma(rectPastillaEnVentana(el, ancho, alto, radio))
          else if (despues) pedirTamano(despues)
        }
        cerrando.value = false
        limpiarRenglones()
      })
    },
  })
}

/** Con una animación del panel en curso (tarjeta que entra o sale, plegado) la pastilla la acompaña con su duración y curva. */
function ajustarTamano() {
  const acompanar = isSoft() ? null : duracionEnCurso()
  void nextTick(() => (cerrando.value ? aplicarCierre() : aplicar(false, acompanar)))
}

function sync(prev: ModoNotch | undefined) {
  const abriendo = prev !== undefined && prev === 'cerrado' && props.modo !== 'cerrado'
  const cerrandoModo = prev !== undefined && prev !== 'cerrado' && props.modo === 'cerrado'

  if (cerrandoModo) {
    if (isSoft()) {
      void nextTick(() => aplicar(false))
      return
    }
    cerrando.value = true
    void nextTick(() => aplicarCierre())
    return
  }

  if (abriendo) cancelarCierreEnCurso()

  void nextTick(() => aplicar(abriendo))
}

onMounted(() => {
  if (pill.value) gsap.set(pill.value, { xPercent: -50 })
  sync(undefined)
  window.addEventListener('resize', ajustarTamano)
  ro = new ResizeObserver(() => ajustarTamano())
  if (caraInner.value) ro.observe(caraInner.value)
  if (caraFila.value) ro.observe(caraFila.value)
  if (cuerpo.value) ro.observe(cuerpo.value)
  if (pie.value) ro.observe(pie.value)
})

// El pie (la barra) aparece y desaparece con el panel: el que llega después de montar también se observa.
watch(pie, (el, previo) => {
  if (previo) ro?.unobserve(previo)
  if (el) ro?.observe(el)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', ajustarTamano)
  ro?.disconnect()
  hoverTween?.kill()
})

watch(
  () => props.modo,
  (m, prev) => {
    // Si se abre con el puntero encima, la cara vuelve a su tamaño: abierta no lleva zoom.
    if (m !== 'cerrado' && hoverTween && caraInner.value) {
      hoverTween.kill()
      hoverTween = null
      gsap.set(caraInner.value, { scale: 1 })
    }
    sync(prev)
  },
)

watch(
  () => props.foco,
  (foco) => {
    const pedido = tamanoAlCambiarFoco(ultimoVentana, foco)
    if (pedido) puente().tamano(pedido.ancho, pedido.alto, pedido.foco)
  },
)

function onAlternar() {
  if (arrastrado) {
    arrastrado = false
    return
  }
  emit('alternar')
}

function onFacePointerDown(e: PointerEvent) {
  arrastrado = false
  if (!puente().enPrograma || e.button !== 0) return
  punteroInicio = { x: e.clientX, y: e.clientY }
  arrastreIniciado = false
}

function onFacePointerMove(e: PointerEvent) {
  if (!punteroInicio || arrastreIniciado) return
  const dx = e.clientX - punteroInicio.x
  const dy = e.clientY - punteroInicio.y
  if (!superaUmbral(dx, dy)) return
  arrastreIniciado = true
  arrastrado = true
  puente().arrastrar()
}

function onFacePointerUp() {
  punteroInicio = null
}

function onFacePointerCancel() {
  punteroInicio = null
}

function onEnter(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== ' ') return
  if (esCampoTextoNotch(e.target)) return
  e.preventDefault()
  onAlternar()
}

/** Solo la cara cerrada se agranda apenas al pasar el puntero; abierto, el zoom del panel se ve raro. */
function onHoverIn() {
  if (isSoft() || !caraInner.value || props.modo !== 'cerrado') return
  hoverTween?.kill()
  hoverTween = gsap.to(caraInner.value, { scale: 1.04, duration: 0.35, ease: 'orq.spring' })
}

function onHoverOut() {
  if (isSoft() || !caraInner.value || !hoverTween) return
  hoverTween.kill()
  hoverTween = gsap.to(caraInner.value, { scale: 1, duration: 0.35, ease: 'power2.out', onComplete: () => (hoverTween = null) })
}
</script>

<template>
  <div
    ref="pill"
    class="pill"
    :class="{ abierto: pillAbierto(modo, cerrando), circular: circular && !cerrando, redonda: circular, 'en-panel': modo === 'panel' && !cerrando }"
  >
    <Transition name="pill-brillo-fade">
      <div
        v-if="brillo"
        key="brillo"
        class="pill-brillo"
        :style="{ '--pill-brillo': brillo }"
        aria-hidden="true"
      />
    </Transition>
    <div ref="cara" class="cara">
      <span ref="caraFila" class="cara-fila">
        <button
          ref="caraInner"
          type="button"
          class="face"
          :aria-expanded="modo === 'panel'"
          :aria-label="etiqueta || t('notch.pill.colmena')"
          @click="onAlternar"
          @pointerdown="onFacePointerDown"
          @pointermove="onFacePointerMove"
          @pointerup="onFacePointerUp"
          @pointercancel="onFacePointerCancel"
          @keydown="onEnter"
          @mouseenter="onHoverIn"
          @mouseleave="onHoverOut"
        >
          <slot name="cara" />
          <span v-if="escuchando && !ocultarEscucha" class="escucha loop" role="img" :aria-label="t('notch.pill.escuchando')" />
        </button>
        <Transition name="chip-reunion">
          <slot name="extra" />
        </Transition>
      </span>
      <!-- Íconos de la fila (solo los pone el panel abierto): encima de la cara, sin mover su centro ni su ancho. -->
      <Transition name="cara-acciones">
        <div v-if="$slots.acciones" class="cara-acciones"><slot name="acciones" /></div>
      </Transition>
    </div>
    <div v-show="cuerpoVisible(modo, cerrando)" ref="cuerpo" class="cuerpo">
      <slot name="cuerpo" />
    </div>
    <div v-if="$slots.pie" v-show="cuerpoVisible(modo, cerrando)" ref="pie" class="pie">
      <slot name="pie" />
    </div>
  </div>
</template>

<style scoped>
.pill {
  position: fixed;
  top: 0;
  left: 50%;
  z-index: var(--z-hoja);
  isolation: isolate;
  color-scheme: dark;
  background: var(--bg-2);
  border: 1px solid color-mix(in srgb, var(--text) 11%, transparent);
  overflow: hidden;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}
.pill-brillo {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(
    ellipse 260px 180px at 40px 30px,
    color-mix(in srgb, var(--pill-brillo) 15%, transparent),
    transparent 70%
  );
}
.pill-brillo-fade-enter-active,
.pill-brillo-fade-leave-active {
  transition: opacity 0.25s ease;
}
.pill-brillo-fade-enter-from,
.pill-brillo-fade-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .pill-brillo-fade-enter-active,
  .pill-brillo-fade-leave-active {
    transition: none;
  }
}
.cara {
  position: relative;
  z-index: 0;
  width: 100%;
  display: flex;
  justify-content: center;
  box-sizing: border-box;
}
.cara-acciones {
  position: absolute;
  inset: 0 12px;
  z-index: 1;
  display: flex;
  align-items: center;
  pointer-events: none;
}
.cara-acciones-enter-active,
.cara-acciones-leave-active {
  transition: opacity 150ms ease-out;
}
.cara-acciones-enter-from,
.cara-acciones-leave-to {
  opacity: 0;
}
.cara-fila {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.chip-reunion-enter-active,
.chip-reunion-leave-active {
  transition:
    opacity 200ms var(--ease-out),
    transform 200ms var(--ease-out);
}
.chip-reunion-enter-from,
.chip-reunion-leave-to {
  opacity: 0;
  transform: scale(0.8);
}
@media (prefers-reduced-motion: reduce) {
  .chip-reunion-enter-active,
  .chip-reunion-leave-active {
    transition: none;
  }
}
.face {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 16px 3px 4px;
  width: max-content;
  cursor: pointer;
  user-select: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
/* Panel abierto: la colmena es el logo, centrada arriba, y el resumen va abajo, centrado. Las acciones (cara-acciones)
   quedan a los costados, a la altura de la colmena. */
.pill.en-panel .face {
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px 4px;
}
.pill.en-panel .cara-fila {
  align-items: flex-start;
}
.pill.en-panel .cara-acciones {
  align-items: flex-start;
}
/* La forma redonda de la cara va también durante el cierre: la animación mide la cara y tiene que terminar en el
   círculo, no en el óvalo del relleno de siempre. */
.pill.redonda .face {
  gap: 4px;
  padding: 3px;
}
/*
 * Cerrada y redonda, la pastilla abraza la cara: el ancho y el alto que deja la animación quedan sin efecto. Si en
 * Windows una animación no llega a terminar, el círculo no queda estirado en óvalo. Al abrir o cerrar no hay clase
 * circular (ni durante el cierre), así que el morph sigue igual.
 */
.pill.circular {
  width: max-content !important;
  height: max-content !important;
}
/* Con el puntito de la escucha el círculo se estira apenas a su derecha, sin salirse de la forma. */
.pill.redonda .face:has(> :nth-child(2)) {
  padding-right: 8px;
}
.escucha {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: var(--r-circulo);
  background: var(--miel);
  box-shadow: var(--sombra-foco-miel);
  animation: escucha-late 1.8s ease-in-out infinite;
}
@keyframes escucha-late {
  50% {
    opacity: 0.45;
  }
}
@media (prefers-reduced-motion: reduce) {
  .escucha {
    animation: none;
  }
}
.face:focus-visible {
  outline: 1px solid color-mix(in srgb, var(--accent) 50%, transparent);
  outline-offset: -1px;
  border-radius: var(--r-xl);
  box-shadow: var(--sombra-borde-accent-18);
}
.cuerpo {
  position: relative;
  z-index: 0;
  padding: 2px 10px 10px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.pie {
  position: relative;
  z-index: 1;
  padding: 0 10px 10px;
}
:root[data-theme='light'] .pill {
  color-scheme: light;
}
</style>
