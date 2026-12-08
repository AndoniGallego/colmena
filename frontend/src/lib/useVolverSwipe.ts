import { onBeforeUnmount, type Ref, watch } from 'vue'
import { gsap, haptic, isSoft } from '../motion'
import { proyectar, resorte, velocidad, type Muestra } from './fisicaGesto'

const VUELVE_RATIO = 0.5
const MUESTRAS = 6
const UMBRAL_EJE = 8

type Gesto = { id: number; x0: number; y0: number; lock: 'x' | 'y' | null; ancho: number; base: number; x: number; muestras: Muestra[] }

type Opciones = {
  desktop: () => boolean
  onVolver: () => void
  noSwipe?: string
  ancho?: (el: HTMLElement) => number
}

/** Deslizar hacia la derecha en el celu para volver: el panel sigue al dedo y sale con su velocidad; cancelar nunca cierra. */
export function useVolverSwipe(root: Ref<HTMLElement | null>, opts: Opciones) {
  let el: HTMLElement | null = null
  let g: Gesto | null = null

  function down(e: PointerEvent) {
    if (!el || g || opts.desktop() || e.pointerType === 'mouse') return
    if (opts.noSwipe && e.target instanceof Element && e.target.closest(opts.noSwipe)) return
    gsap.killTweensOf(el)
    const base = Number(gsap.getProperty(el, 'x')) || 0
    g = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lock: null, ancho: opts.ancho?.(el) ?? el.clientWidth, base, x: base, muestras: [{ t: e.timeStamp, p: 0 }] }
  }

  function move(e: PointerEvent) {
    if (!g || !el || e.pointerId !== g.id) return
    const dx = e.clientX - g.x0
    const dy = e.clientY - g.y0
    if (!g.lock) {
      if (Math.abs(dx) < UMBRAL_EJE && Math.abs(dy) < UMBRAL_EJE) return
      g.lock = Math.abs(dx) > Math.abs(dy) * 1.4 && (dx > 0 || g.base > 0) ? 'x' : 'y'
      if (g.lock === 'x') {
        try {
          el.setPointerCapture?.(e.pointerId)
        } catch {
          /* captura no disponible */
        }
      }
    }
    if (g.lock !== 'x') return
    g.muestras.push({ t: e.timeStamp, p: dx })
    if (g.muestras.length > MUESTRAS) g.muestras.shift()
    g.x = Math.max(0, g.base + dx)
    gsap.set(el, { x: g.x })
  }

  function up(e: PointerEvent) {
    if (!g || !el || e.pointerId !== g.id) return
    const s = g
    const target = el
    g = null
    if (s.lock !== 'x' && s.base === 0) return
    const x = s.lock === 'x' ? s.x : s.base
    const v = s.lock === 'x' ? velocidad(s.muestras, e.timeStamp) : 0
    const vuelve = e.type !== 'pointercancel' && proyectar(x, v) > s.ancho * VUELVE_RATIO
    if (isSoft()) {
      gsap.set(target, { x: 0 })
      if (vuelve) opts.onVolver()
      return
    }
    if (vuelve) {
      haptic(8)
      const { duration, ease } = resorte(x, s.ancho, v)
      gsap.to(target, { x: s.ancho, duration, ease, onComplete: opts.onVolver })
    } else {
      const { duration, ease } = resorte(x, 0, v)
      gsap.to(target, { x: 0, duration, ease, clearProps: 'transform' })
    }
  }

  function attach(next: HTMLElement | null) {
    detach()
    el = next
    el?.addEventListener('pointerdown', down)
    el?.addEventListener('pointermove', move)
    el?.addEventListener('pointerup', up)
    el?.addEventListener('pointercancel', up)
  }
  function detach() {
    el?.removeEventListener('pointerdown', down)
    el?.removeEventListener('pointermove', move)
    el?.removeEventListener('pointerup', up)
    el?.removeEventListener('pointercancel', up)
    el = null
    g = null
  }

  watch(root, attach, { immediate: true, flush: 'post' })
  onBeforeUnmount(detach)
}
