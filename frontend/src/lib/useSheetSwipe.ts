import { onBeforeUnmount, nextTick, type Ref, watch } from 'vue'
import { gsap, isSoft } from '../motion'
import { proyectar, resorte, velocidad, type Muestra } from './fisicaGesto'

const GRAB = '.sheet-grip, .sheet-title'
const SKIP = 'button, a, input, select, textarea, label'
const CLOSE_RATIO = 0.5
const FLICK_VEL = 0.5
const FLICK_MIN = 24
const MUESTRAS = 6
const LEAVING = '[class*="-leave-active"]'

const rubber = (dy: number) => -Math.sqrt(-dy) * 2

/** Arrastrar hacia abajo (o hacia arriba con direccion 'arriba') desde la barrita o el título cierra la hoja; si no alcanza, vuelve. */
export function useSheetSwipe(
  panel: Ref<HTMLElement | null>,
  onClose: () => void,
  opts: { direccion?: 'abajo' | 'arriba'; activo?: () => boolean } = {},
) {
  const sign = opts.direccion === 'arriba' ? -1 : 1
  let el: HTMLElement | null = null
  let id = -1
  let startY = 0
  let dy = 0
  let base = 0
  let muestras: Muestra[] = []
  let back: gsap.core.Tween | null = null
  let setY: ((y: number) => void) | null = null

  function shown(raw: number) {
    return raw >= 0 ? raw : rubber(raw)
  }

  function down(e: PointerEvent) {
    if (!el || id !== -1 || e.pointerType === 'mouse' || opts.activo?.() === false) return
    const t = e.target instanceof Element ? e.target : null
    if (!t?.closest(GRAB) || t.closest(SKIP)) return
    id = e.pointerId
    startY = e.clientY
    back?.kill()
    back = null
    base = (Number(gsap.getProperty(el, 'y')) || 0) * sign
    muestras = [{ t: e.timeStamp, p: base }]
    dy = base
    const q = gsap.quickSetter(el, 'y', 'px') as (y: number) => void
    setY = (y) => q(y * sign)
    try {
      el.setPointerCapture?.(id)
    } catch {
      /* captura no disponible */
    }
  }

  function move(e: PointerEvent) {
    if (!el || e.pointerId !== id) return
    dy = (e.clientY - startY) * sign + base
    muestras.push({ t: e.timeStamp, p: dy })
    if (muestras.length > MUESTRAS) muestras.shift()
    setY?.(shown(dy))
  }

  function settle(target: HTMLElement, v: number) {
    if (isSoft()) {
      gsap.set(target, { y: 0 })
      return
    }
    const { duration, ease } = resorte(shown(dy), 0, v)
    back = gsap.to(target, { y: 0, duration, ease, clearProps: 'y' })
  }

  function keepLeaving(target: HTMLElement, v: number) {
    if (isSoft()) return
    const { duration, ease } = resorte(shown(dy), target.offsetHeight, v)
    back = gsap.to(target, { y: target.offsetHeight * sign, duration, ease })
  }

  function up(e: PointerEvent) {
    if (!el || e.pointerId !== id) return
    const target = el
    id = -1
    const cancelled = e.type === 'pointercancel'
    const v = velocidad(muestras, e.timeStamp)
    const alto = target.offsetHeight || 1
    const flick = v > FLICK_VEL && dy > FLICK_MIN
    const cierra = !cancelled && dy > 0 && (flick || proyectar(dy, v) > alto * CLOSE_RATIO)
    gsap.set(target, { y: shown(dy) * sign })
    if (!cierra) return settle(target, v)
    onClose()
    void nextTick(() => {
      if (!target.isConnected || gsap.isTweening?.(target)) return
      if (target.closest(LEAVING)) keepLeaving(target, v)
      else settle(target, v)
    })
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
    setY = null
    id = -1
  }

  watch(panel, attach, { immediate: true, flush: 'post' })
  onBeforeUnmount(detach)
}
