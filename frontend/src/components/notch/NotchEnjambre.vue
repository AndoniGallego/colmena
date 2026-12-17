<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n'
import { soft } from '../../motion'
import { caminoCelda, colorCelda, COLORES_RESPALDO, dibujarAnillo, rgbDeHex, TOKEN_ESTADO, type EstadoAnillo, type Rgb } from '../../lib/anillo'
import type { AbejaSesion } from '../../lib/enjambreLugares'
import {
  crearEnjambre,
  latir,
  cuadroQuieto,
  enReposo,
  fijarColores,
  LADO_COLMENA,
  lugarXY,
  nucleo,
  paso,
  poses,
  posesCerrado,
  R_NOTCH,
  sincronizar,
} from '../../lib/enjambreMotor'

const props = defineProps<{
  abejas: AbejaSesion[]
  urgente: boolean
  live: boolean
  resumen: string
  /** Pedido de latido de un lugar (cuando suelta una acción del panel; -1 es el núcleo); `n` cambia en cada pedido. */
  latido?: { lugar: number; n: number } | null
  lado?: number
  /** Cerrado: el logo quieto con luz (propuesta C). Abierto: cada sesión es su avatar en su celda. */
  cerrado?: boolean
}>()

/** El lienzo sangra por fuera del hueco (margen negativo) para que el brillo no se corte en el borde. */
const SANGRIA = 10
/** Lado del hueco: 36 cerrado, 54 en el panel abierto (lo pasa NotchApp); las celdas se escalan con él. */
const lado = computed(() => props.lado ?? LADO_COLMENA)
const lienzo = computed(() => lado.value + 2 * SANGRIA)
const hueco = computed(() => ({ x: SANGRIA, y: SANGRIA, h: lado.value, ancho: lado.value }))

const cv = ref<HTMLCanvasElement | null>(null)
const etiqueta = computed(() =>
  props.abejas.length ? t('notch.enjambre.etiqueta', { resumen: props.resumen }) : t('notch.enjambre.vacio'),
)

/** Los colores salen de los tokens del tema oscuro (html.notch); si falta uno, se avisa y se usa el respaldo. */
function leerColores(): Record<EstadoAnillo, Rgb> {
  const estilo = getComputedStyle(document.documentElement)
  const out = { ...COLORES_RESPALDO }
  for (const [estado, token] of Object.entries(TOKEN_ESTADO) as [EstadoAnillo, string][]) {
    const v = estilo.getPropertyValue(token)
    try {
      out[estado] = rgbDeHex(v)
    } catch (e) {
      console.warn(`[enjambre] el token ${token} no es un color; uso el de respaldo`, e)
    }
  }
  return out
}

const enjambre = crearEnjambre()
sincronizar(enjambre, props.abejas, false)

let ctx: CanvasRenderingContext2D | null = null
let raf = 0
let ultimo = 0
let visible = true
let io: IntersectionObserver | null = null

const quieto = () => soft.value || !props.live

/** El notch es negro en los dos temas: la tinta del logo es la del tema oscuro (--text). */
const TINTA: Rgb = [233, 231, 223]
const rgba = (c: readonly number[], a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
/** Fondo de una celda vacía, como --mark-dim del logo; un poco más marcado si hay una sesión en reposo o esperando. */
const FONDO = rgba(TINTA, 0.15)
const FONDO_OCUPADO = rgba(TINTA, 0.24)

/** El panal: seis celdas de fondo, el núcleo (tinta, o miel si alguien espera) y encima las celdas de las sesiones. */
function pintar() {
  const c = ctx
  const el = cv.value
  if (!c || !el) return
  c.clearRect(0, 0, lienzo.value, lienzo.value)
  const h = hueco.value
  const k = h.h / LADO_COLMENA
  const vista = { cerrado: !!props.cerrado, quieto: quieto() }
  const apagadas = new Set(enjambre.miembros.filter((m) => !m.saliendo && (m.anillo.estado === 'nada' || m.anillo.estado === 'tetoca')).map((m) => m.lugar))
  for (let i = 0; i < 6; i++) {
    const l = lugarXY(i)
    caminoCelda(c, h.x + l.x * k, h.y + l.y * k, R_NOTCH * k)
    c.fillStyle = vista.cerrado && apagadas.has(i) ? FONDO_OCUPADO : FONDO
    c.fill()
  }
  const n = nucleo(enjambre, h, vista)
  const miel = colorCelda(enjambre.colores.tetoca, 1)
  const tinta = TINTA.map((v, i) => v + (miel[i] - v) * n.miel)
  c.save()
  if (n.miel) {
    c.shadowColor = rgba(tinta, 0.6)
    c.shadowBlur = n.R * 0.7
  }
  caminoCelda(c, n.x, n.y, n.R * n.escala)
  c.fillStyle = rgba(tinta, 1)
  c.fill()
  c.restore()
  const todas = poses(enjambre, h)
  for (const p of vista.cerrado ? posesCerrado(enjambre, h, vista.quieto) : todas) dibujarAnillo(c, p.x, p.y, p.R, p.pose)
}

function puedeCorrer() {
  return !quieto() && visible && !document.hidden && ctx !== null
}

function cortar() {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

/** El rAF viene a 60 Hz o más; con 30 cuadros por segundo el movimiento se ve igual y cuesta la mitad. */
const CUADRO_MIN_MS = 1000 / 30 - 4

function tick(ahora: number) {
  raf = 0
  const dtMs = ahora - ultimo
  if (dtMs >= 0 && dtMs < CUADRO_MIN_MS) {
    if (puedeCorrer()) raf = requestAnimationFrame(tick)
    return
  }
  paso(enjambre, dtMs / 1000)
  ultimo = ahora
  pintar()
  if (!enReposo(enjambre) && puedeCorrer()) raf = requestAnimationFrame(tick)
}

/** Despierta el bucle, o con soft / sin conexión pinta un cuadro quieto. */
function despertar() {
  if (!ctx) return
  if (quieto()) {
    cortar()
    cuadroQuieto(enjambre)
    pintar()
    return
  }
  if (raf || !puedeCorrer()) return
  ultimo = performance.now()
  raf = requestAnimationFrame(tick)
}

function alVisibilidad() {
  if (document.hidden) cortar()
  else despertar()
}

watch(
  () => props.abejas,
  (a) => {
    sincronizar(enjambre, a)
    despertar()
  },
  { deep: true },
)

watch([soft, () => props.live], () => despertar())
watch(
  () => props.cerrado,
  () => {
    pintar()
    despertar()
  },
)
watch(
  () => props.latido,
  (l) => {
    if (l && latir(enjambre, l.lugar)) despertar()
  },
)

/** Ajusta el buffer del lienzo al lado y al DPR (cambiar el tamaño borra el lienzo y su transformación). */
function dimensionar() {
  const el = cv.value
  if (!el || !ctx) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  el.width = el.height = Math.round(lienzo.value * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

watch(lado, () => {
  dimensionar()
  pintar()
  despertar()
})

onMounted(() => {
  const el = cv.value
  if (!el) return
  ctx = el.getContext('2d')
  if (!ctx) {
    console.warn('[enjambre] el canvas no dio un contexto 2D; el panal no se dibuja')
    return
  }
  dimensionar()
  fijarColores(enjambre, leerColores())
  sincronizar(enjambre, props.abejas, false)
  document.addEventListener('visibilitychange', alVisibilidad)
  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver((ents) => {
      visible = ents.some((x) => x.isIntersecting)
      if (visible) despertar()
      else cortar()
    })
    io.observe(el)
  }
  pintar()
  despertar()
})

onBeforeUnmount(() => {
  cortar()
  document.removeEventListener('visibilitychange', alVisibilidad)
  io?.disconnect()
})
</script>

<template>
  <canvas
    ref="cv"
    class="notch-enjambre"
    role="img"
    :aria-label="etiqueta"
    :style="{ width: `${lienzo}px`, height: `${lienzo}px`, margin: `-${SANGRIA}px` }"
  />
</template>

<style scoped>
.notch-enjambre { display: block; flex: none; pointer-events: none; }
</style>
