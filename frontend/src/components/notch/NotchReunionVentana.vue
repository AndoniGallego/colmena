<script setup lang="ts">
import { idioma, t } from '../../i18n'
import { avisarIdioma } from '../../lib/notchPuente'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ALTO_ACHICADO, ventanaAchica } from '../../lib/reunionBarra'
import { normalizarLector } from '../../lib/reunionPuente'
import {
  APERTURA_S,
  type AvisoVuelo,
  CIERRE_S,
  crearPuenteReunion,
  DURACION_VUELO_S,
  EASE_VUELO,
  ESCALA_NOTCH,
  GRACIA_SALE_MS,
  reducirVuelo,
  type AccionVuelo,
  type FaseVuelo,
  ventanaSinMarco,
} from '../../lib/reunionVuelo'
import { gsap, isSoft, useGsap } from '../../motion'
import { auth } from '../../state/app'
import { cargarEstado, fijarEnVentana, reunion } from '../../state/reunion'
import NotchLogin from './NotchLogin.vue'
import NotchReunion from './NotchReunion.vue'

let soltarLector: (() => void) | null = null
let soltarVuelo: (() => void) | null = null
let desmontado = false

const { run } = useGsap()
const puente = crearPuenteReunion()
const tarjeta = ref<HTMLElement | null>(null)
/** Punto de miel donde se cierra la tarjeta: ahí aparece la abejita que la lleva al notch. */
const punto = ref<HTMLElement | null>(null)
/** Con una app vieja la ventana tiene marco y fondo propio: ni transparencia ni botón para guardarla. */
const sinMarco = ventanaSinMarco(window.location.search)
let fase: FaseVuelo = 'normal'
/** La app nueva sabe achicar la ventana (`achica=1`); solo existe en la ventana sin marco. */
const achicable = sinMarco && ventanaAchica(window.location.search)
const achicada = ref(false)
let achicando = false
/** Recorte de la página al achicar/agrandar: la ventana es transparente y cambia de alto de una vez. */
const RECORTE_S = 0.24
const ESPERA_RESIZE_MS = 200
let seguro: ReturnType<typeof setTimeout> | null = null

const pasar = (a: AccionVuelo) => (fase = reducirVuelo(fase, a))
const duracion = () => (isSoft() ? 0 : DURACION_VUELO_S)
const durar = (s: number) => (isSoft() ? 0 : s)

function cancelarSeguro() {
  if (seguro !== null) clearTimeout(seguro)
  seguro = null
}

function apagarPunto() {
  if (!punto.value) return
  gsap.killTweensOf(punto.value)
  gsap.set(punto.value, { opacity: 0, scale: 0 })
}

/** La tarjeta se ve entera, sin restos del vuelo. */
function restaurar() {
  apagarPunto()
  if (!tarjeta.value) return
  gsap.killTweensOf(tarjeta.value)
  gsap.set(tarjeta.value, { clearProps: 'transform,opacity,transformOrigin' })
}

/** Se cierra hacia su centro hasta quedar en un punto de miel; la abejita lo levanta desde ahí. */
function cerrarEnPunto() {
  run(() => {
    if (!tarjeta.value || !punto.value) return
    const d = durar(CIERRE_S)
    gsap.to(tarjeta.value, {
      scale: 0,
      opacity: 0,
      transformOrigin: '50% 50%',
      duration: d,
      ease: 'power2.in',
      onComplete: () => void pasar('oculta'),
    })
    gsap.fromTo(
      punto.value,
      { opacity: 0, scale: 0 },
      { opacity: 1, scale: 1, duration: d * 0.4, delay: d * 0.6, ease: 'power2.out' },
    )
  })
}

/** App vieja: se achica hacia arriba al centro mientras la app mueve la ventana al notch. */
function achicarHaciaArriba() {
  run(() => {
    if (!tarjeta.value) return
    gsap.to(tarjeta.value, {
      scale: ESCALA_NOTCH,
      opacity: 0,
      duration: duracion(),
      ease: EASE_VUELO,
      onComplete: () => void pasar('oculta'),
    })
  })
}

async function alNotch() {
  // Con el recorte de achicar/agrandar en curso no arranca el vuelo: las dos animaciones se cruzarían.
  if (achicando) return
  if (pasar('al_notch') !== 'yendo') return
  const modo = await puente.alNotch(!isSoft())
  if (modo === null) {
    restaurar()
    pasar('fallo')
  } else if (modo === 'abeja') {
    cerrarEnPunto()
  } else if (modo === 'directo') {
    if (tarjeta.value) gsap.set(tarjeta.value, { opacity: 0 })
    pasar('oculta')
  } else {
    achicarHaciaArriba()
  }
}

/** Abre la tarjeta desde el punto donde la dejó la abejita, en su lugar y tamaño. */
function abrirDesdePunto() {
  run(() => {
    if (!tarjeta.value) return
    const d = durar(APERTURA_S)
    if (punto.value) {
      gsap.killTweensOf(punto.value)
      gsap.to(punto.value, { opacity: 0, scale: 0, duration: d * 0.5, ease: 'power2.in' })
    }
    gsap.killTweensOf(tarjeta.value)
    gsap.fromTo(
      tarjeta.value,
      { scale: 0, opacity: 0, transformOrigin: '50% 50%' },
      {
        scale: 1,
        opacity: 1,
        duration: d,
        ease: 'power2.out',
        clearProps: 'transform,opacity,transformOrigin',
        onComplete: () => void pasar('llego'),
      },
    )
  })
}

/** La app la sacó del notch: `abre` desde el punto, `aparece` entera, `sale` (app vieja) crece mientras viaja. */
function alSalir(aviso: AvisoVuelo) {
  cancelarSeguro()
  if (pasar('sale') !== 'saliendo') return
  if (aviso === 'abre') return abrirDesdePunto()
  if (aviso === 'aparece') {
    restaurar()
    pasar('llego')
    return
  }
  run(() => {
    if (!tarjeta.value) return
    gsap.killTweensOf(tarjeta.value)
    gsap.fromTo(
      tarjeta.value,
      { scale: ESCALA_NOTCH, opacity: 0 },
      {
        scale: 1,
        opacity: 1,
        duration: duracion(),
        ease: EASE_VUELO,
        clearProps: 'transform,opacity',
        onComplete: () => void pasar('llego'),
      },
    )
  })
}

/** Anima el recorte de abajo entre el alto entero de la tarjeta y el achicado (en px, con las esquinas redondeadas). */
function animarRecorte(haciaAchicada: boolean): Promise<void> {
  return new Promise((listo) => {
    const el = tarjeta.value
    if (!el || isSoft()) return listo()
    const radio = getComputedStyle(el).borderTopLeftRadius || '0px'
    const bajo = Math.max(0, el.clientHeight - ALTO_ACHICADO)
    const recorte = (px: number) => `inset(0px 0px ${px}px 0px round ${radio})`
    gsap.killTweensOf(el, 'clipPath')
    gsap.fromTo(
      el,
      { clipPath: recorte(haciaAchicada ? 0 : bajo) },
      { clipPath: recorte(haciaAchicada ? bajo : 0), duration: RECORTE_S, ease: 'power2.out', onComplete: () => listo() },
    )
  })
}

function sinRecorte() {
  if (!tarjeta.value) return
  gsap.killTweensOf(tarjeta.value, 'clipPath')
  gsap.set(tarjeta.value, { clearProps: 'clipPath' })
}

/** Espera a que la ventana cambie de tamaño (o un rato, si el evento no llega). */
function esperarResize(): Promise<void> {
  return new Promise((listo) => {
    const fin = () => {
      clearTimeout(t)
      window.removeEventListener('resize', fin)
      listo()
    }
    const t = setTimeout(fin, ESPERA_RESIZE_MS)
    window.addEventListener('resize', fin)
  })
}

/** Al achicar, primero el recorte y después la ventana; al agrandar, al revés: nunca se ve un borde suelto. */
async function achicar() {
  if (!achicable || achicando || fase !== 'normal') return
  achicando = true
  try {
    if (!achicada.value) {
      await animarRecorte(true)
      achicada.value = true
      sinRecorte()
      if (!(await puente.achicar(true, ALTO_ACHICADO))) achicada.value = false
    } else {
      if (!(await puente.achicar(false))) return
      await esperarResize()
      achicada.value = false
      // El recorte arranca en el mismo cuadro en que vuelve la lista (microtarea, antes de pintar).
      await nextTick()
      await animarRecorte(false)
      sinRecorte()
    }
  } finally {
    achicando = false
  }
}

/** Si la ventana se ve y no llegó el aviso de salida, nunca queda visible y vacía. */
function vigilarVisible() {
  if (document.visibilityState === 'hidden') return
  if (fase !== 'yendo' && fase !== 'guardada') return
  cancelarSeguro()
  const esperada = fase
  seguro = setTimeout(() => {
    seguro = null
    if (fase !== esperada) return
    pasar('visible_sin_aviso')
    restaurar()
  }, GRACIA_SALE_MS)
}

async function seguirVuelo() {
  const u = await puente.alVuelo(alSalir)
  if (desmontado) u()
  else soltarVuelo = u
}

/** El lector vive en el notch: acá solo se refleja su estado (Sin subtítulos, Pausado...). */
async function seguirLector() {
  const tauri = window.__TAURI__
  const invoke = tauri?.core?.invoke
  const listen = tauri?.event?.listen
  if (typeof listen === 'function') {
    const u = await listen('reunion-lector', (e) => {
      const l = normalizarLector((e as { payload?: unknown } | null)?.payload)
      if (l) reunion.value = { ...reunion.value, lector: l.estado }
    }).catch(() => null)
    if (typeof u === 'function') {
      if (desmontado) u()
      else soltarLector = u as () => void
    }
  }
  if (typeof invoke === 'function') {
    const l = normalizarLector({ estado: await invoke('reunion_estado').catch(() => null) })
    if (l) reunion.value = { ...reunion.value, lector: l.estado }
  }
}

onMounted(() => {
  document.documentElement.classList.add('vista-reunion')
  if (sinMarco) document.documentElement.classList.add('reunion-sin-marco')
  fijarEnVentana(true)
  avisarIdioma(idioma.value)
  void seguirLector()
  void seguirVuelo()
  if (achicable) void puente.achicar(false)
  window.addEventListener('focus', vigilarVisible)
  document.addEventListener('visibilitychange', vigilarVisible)
})

watch(idioma, (i) => avisarIdioma(i))

onBeforeUnmount(() => {
  desmontado = true
  cancelarSeguro()
  if (tarjeta.value) gsap.killTweensOf(tarjeta.value, 'clipPath')
  window.removeEventListener('focus', vigilarVisible)
  document.removeEventListener('visibilitychange', vigilarVisible)
  soltarLector?.()
  soltarVuelo?.()
  fijarEnVentana(false)
  document.documentElement.classList.remove('vista-reunion', 'reunion-sin-marco')
})

// Al abrirse (o al volver la sesión) se pone al día con el back; después siguen los eventos.
watch(
  auth,
  (a) => {
    if (a === 'ready') void cargarEstado()
  },
  { immediate: true },
)
</script>

<template>
  <main
    ref="tarjeta"
    class="ventana"
    :class="{ 'sin-marco': sinMarco, pegada: auth === 'ready', achicada: achicable && achicada }"
    :style="{ '--alto-achicado': `${ALTO_ACHICADO}px` }"
  >
    <NotchLogin v-if="auth === 'login'" />
    <p v-else-if="auth !== 'ready'" class="espera" role="status">{{ t('notch.app.conectando') }}</p>
    <NotchReunion
      v-else
      ventana
      :sin-marco="sinMarco"
      :achicable="achicable"
      :achicada="achicable && achicada"
      @al-notch="alNotch"
      @achicar="achicar"
    />
  </main>
  <span ref="punto" class="punto-miel" aria-hidden="true" />
</template>

<style>
html.vista-reunion,
html.vista-reunion body {
  height: 100%;
  overflow: hidden;
  background: var(--bg);
}
html.vista-reunion .fx-layer {
  display: none;
}
/* Solo la ventana nueva (sin marco) es transparente: la tarjeta (.ventana) pone el fondo y las esquinas. */
html.reunion-sin-marco,
html.reunion-sin-marco body {
  background: transparent;
}
/* Igual que el notch: sin color-scheme forzado ni grano a pantalla completa, para que las esquinas queden transparentes. */
html.reunion-sin-marco,
html.reunion-sin-marco[data-theme='dark'],
html.reunion-sin-marco[data-theme='light'] {
  color-scheme: normal;
}
html.reunion-sin-marco body::after {
  display: none;
}
</style>

<style scoped>
.ventana {
  height: 100dvh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 10px 12px 12px;
  background: var(--bg);
  color: var(--text);
  transform-origin: 50% 0;
}
.ventana.sin-marco {
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
}
/* Con la reunión, la barra y la lista llegan hasta el borde de la ventana. */
.ventana.pegada {
  padding: 0;
}
.ventana.achicada {
  height: var(--alto-achicado);
}
.punto-miel {
  position: fixed;
  top: 50%;
  left: 50%;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border-radius: var(--r-circulo);
  background: var(--miel);
  box-shadow:
    0 0 0 4px var(--miel-soft),
    0 0 18px var(--miel);
  opacity: 0;
  /* transform (no la propiedad scale): gsap lo lee y lo anima. */
  transform: scale(0);
  pointer-events: none;
}
.espera {
  margin: 0;
  padding: 24px 6px;
  font: 500 var(--t-sm) var(--font-ui);
  color: var(--text-3);
}
</style>
