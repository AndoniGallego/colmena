<script setup lang="ts">
// El logo de Colmena: el panal (una celda al centro y seis alrededor). Las celdas del anillo se encienden con las
// sesiones trabajando; el centro late si alguien espera. Lo usa BrandMark (barra, login, cargador).
import { computed, onMounted, ref, watch } from 'vue'
import { brandHop, gsap, isSoft, soft, useGsap } from '../../motion'
import { panalGeo } from '../../lib/colmena'
import { MARK_DEFAULTS, beat, breathe, comet, litCount, markMode, type MarkProps } from './marca'

const props = withDefaults(defineProps<MarkProps>(), MARK_DEFAULTS)

const geo = panalGeo()
const lit = computed(() => litCount(props, 6))
const mode = computed(() => markMode(props))
const { run } = useGsap()

const svg = ref<SVGSVGElement | null>(null)
const core = ref<SVGPathElement | null>(null)
const wave = ref<SVGPathElement | null>(null)
const cells: SVGGElement[] = []
const glows: SVGGElement[] = []
const lights: SVGPathElement[] = []
const into = <T,>(arr: T[], i: number) => (el: unknown) => {
  if (el) arr[i] = el as T
}

let shown = 0
let ready = false
let busy = false
let breath: gsap.core.Tween | null = null
let chase: gsap.core.Timeline | null = null
let alert: gsap.core.Timeline | null = null
let firefly: gsap.core.Tween | null = null
let hum: gsap.core.Tween | null = null
let dim: gsap.core.Tween | null = null

function stopBreath() {
  breath?.kill()
  breath = null
  gsap.set(glows, { opacity: 1 })
}
function stopChase() {
  if (!chase && !dim) return
  chase?.kill()
  dim?.kill()
  chase = dim = null
  gsap.set(lights, { opacity: 0, scale: 1 })
  gsap.set(svg.value, { opacity: 1 })
  shown = 0
}
function stopAlert() {
  alert?.kill()
  alert = null
  gsap.set(core.value, { scale: 1 })
  gsap.set(wave.value, { opacity: 0, scale: 1 })
}
function stopFirefly() {
  firefly?.kill()
  firefly = null
}
function stopHum() {
  hum?.kill()
  hum = null
  gsap.set(core.value, { scale: 1 })
}

/** Enciende las primeras `n` celdas del anillo; las nuevas brotan con rebote. */
function setLit(n: number, animate: boolean) {
  lights.forEach((el, i) => {
    const on = i < n
    if (!animate) return void gsap.set(el, { opacity: on ? 1 : 0, scale: 1, overwrite: true })
    if (on === i < shown) return
    if (on) gsap.fromTo(el, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.9, ease: 'orq.spring', delay: Math.max(0, i - shown) * 0.08, overwrite: true })
    else gsap.to(el, { opacity: 0, scale: 0.7, duration: 0.45, ease: 'power2.in', overwrite: true })
  })
  shown = n
}

/** En reposo, una celda al azar se prende apenas y se apaga: la colmena sigue viva. */
function scheduleFirefly(delay: number) {
  firefly = gsap.delayedCall(delay, () => {
    const el = gsap.utils.random(lights)
    gsap.fromTo(el, { opacity: 0 }, { opacity: 0.42, duration: 1.1, ease: 'sine.inOut', yoyo: true, repeat: 1, overwrite: true })
    scheduleFirefly(gsap.utils.random(2.2, 4.4))
  })
}

function apply() {
  if (!ready || busy) return
  run(() => {
    if (mode.value === 'loader') {
      stopBreath()
      stopAlert()
      stopFirefly()
      if (isSoft()) {
        chase?.kill()
        chase = null
        gsap.set(lights, { opacity: 0.55, scale: 1 })
        dim ??= gsap.fromTo(svg.value, { opacity: 1 }, { opacity: 0.5, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: -1 })
        return
      }
      dim?.kill()
      dim = null
      gsap.set(svg.value, { opacity: 1 })
      chase ??= comet(lights, 0.15, 0.62)
      hum ??= gsap.to(core.value, { scale: 0.9, duration: 0.45, ease: 'sine.inOut', yoyo: true, repeat: -1 })
      return
    }
    if (chase || dim) {
      stopChase()
      stopHum()
    }
    if (isSoft()) {
      stopBreath()
      stopAlert()
      stopFirefly()
      stopHum()
      setLit(lit.value, false)
      return
    }
    setLit(lit.value, true)
    if (lit.value > 0) {
      stopFirefly()
      breath ??= breathe(glows)
    } else {
      stopBreath()
      if (!firefly) scheduleFirefly(gsap.utils.random(0.8, 2))
    }
    if (mode.value === 'attention') {
      stopHum()
      alert ??= beat(core.value!, wave.value!)
    } else {
      stopAlert()
      hum ??= gsap.to(core.value, { scale: 1.045, duration: 2.4, ease: 'sine.inOut', yoyo: true, repeat: -1 })
    }
  })
}

/** Al confirmar un traspaso, una ola recorre el anillo. */
function hop() {
  if (!ready || mode.value === 'loader') return
  if (isSoft()) return void run(() => gsap.fromTo(svg.value, { opacity: 0.4 }, { opacity: 1, duration: 0.4 }))
  busy = true
  stopBreath()
  stopFirefly()
  run(() => {
    gsap
      .timeline({
        onComplete: () => {
          busy = false
          apply()
        },
      })
      .to(lights, { opacity: 1, scale: 1, duration: 0.14, ease: 'power2.out', stagger: 0.06, overwrite: true }, 0)
      .to(cells, { scale: 1.16, duration: 0.16, ease: 'power2.out', yoyo: true, repeat: 1, stagger: 0.06 }, 0)
      .to(core.value, { scale: 0.86, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.inOut' }, 0)
      .to(lights, { opacity: (i: number) => (i < shown ? 1 : 0), duration: 0.55, ease: 'power2.inOut', stagger: 0.06 }, 0.42)
  })
}

onMounted(() => {
  run(() => {
    geo.ring.forEach((c, i) => gsap.set([cells[i], lights[i]], { svgOrigin: `${c.x} ${c.y}` }))
    gsap.set([core.value, wave.value], { svgOrigin: '32 32' })
    gsap.set(lights, { opacity: 0 })
    const go = () => {
      ready = true
      apply()
    }
    if (!props.intro) return go()
    if (isSoft()) return void gsap.from(svg.value, { opacity: 0, duration: 0.35, onComplete: go })
    gsap
      .timeline({ delay: 0.12, onComplete: go })
      .from(core.value, { scale: 0, duration: 0.7, ease: 'orq.spring' }, 0)
      .from(cells, { scale: 0, opacity: 0, duration: 0.85, ease: 'orq.spring', stagger: 0.07 }, 0.18)
  })
})

watch([lit, mode, soft], apply)
watch(brandHop, hop)
</script>

<template>
  <svg
    ref="svg"
    class="mark"
    :class="{ off: !live }"
    :data-mode="mode"
    viewBox="0 0 64 64"
    :width="size"
    :height="size"
    aria-hidden="true"
  >
    <g v-for="(c, i) in geo.ring" :key="i" :ref="into(cells, i)">
      <path class="dim" :d="c.d" />
      <g :ref="into(glows, i)"><path :ref="into(lights, i)" class="lit" :d="c.d" /></g>
    </g>
    <path ref="wave" class="wave" :d="geo.center.d" opacity="0" />
    <path ref="core" class="core" :d="geo.center.d" />
  </svg>
</template>

<style scoped>
.mark {
  display: block;
  flex: none;
  overflow: visible;
}
.dim { fill: var(--mark-dim); }
.lit { fill: var(--mark-lit); }
.core {
  fill: var(--mark-ink);
  transition: fill 0.5s var(--ease-in-out);
}
.wave { fill: none; stroke: var(--mark-alert); stroke-width: 1.6; }
.mark[data-mode='attention'] .core { fill: var(--mark-alert); }
</style>
