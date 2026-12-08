// @vitest-environment jsdom
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const xs = new Map<HTMLElement, number>()
const x = (el: HTMLElement) => xs.get(el) ?? 0
type A = { x?: number; duration?: number; ease?: unknown; onComplete?: () => void }
const toMock = vi.fn((el: HTMLElement, v: A) => {
  if (v.x !== undefined) xs.set(el, v.x)
  return { kill: vi.fn() }
})
const killMock = vi.fn()
const soft = { v: false }
vi.mock('../motion', () => ({
  gsap: {
    set: (el: HTMLElement, v: A) => v.x !== undefined && xs.set(el, v.x),
    to: (el: HTMLElement, v: A) => toMock(el, v),
    killTweensOf: (el: HTMLElement) => killMock(el),
    getProperty: (el: HTMLElement) => x(el),
  },
  isSoft: () => soft.v,
  haptic: vi.fn(),
}))

const { useVolverSwipe } = await import('./useVolverSwipe')

function setup(opts: { desktop?: boolean } = {}) {
  const onVolver = vi.fn()
  const Comp = defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null)
      useVolverSwipe(root, { desktop: () => !!opts.desktop, ancho: () => 390, onVolver, noSwipe: '.tabla' })
      return () => h('section', { ref: root }, [h('div', { class: 'tabla' }), h('p', { class: 'cuerpo' })])
    },
  })
  const w = mount(Comp, { attachTo: document.body })
  return { w, root: w.element as HTMLElement, onVolver, cuerpo: w.element.querySelector('.cuerpo') as HTMLElement, tabla: w.element.querySelector('.tabla') as HTMLElement }
}

function ptr(type: string, target: Element, px: number, py: number, t: number, pointerType = 'touch') {
  const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
  Object.assign(e, { pointerId: 1, clientX: px, clientY: py, pointerType })
  Object.defineProperty(e, 'timeStamp', { value: t })
  target.dispatchEvent(e)
}
const lastTo = () => toMock.mock.calls.at(-1) as unknown as [HTMLElement, A]

beforeEach(() => {
  xs.clear()
  toMock.mockClear()
  killMock.mockClear()
  soft.v = false
})

describe('useVolverSwipe', () => {
  it('arrastrar más de la mitad despacio vuelve; el panel sigue al dedo', async () => {
    const { w, root, cuerpo, onVolver } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 100, 5, 500)
    expect(x(root)).toBe(100)
    ptr('pointermove', cuerpo, 220, 5, 1000)
    ptr('pointerup', cuerpo, 220, 5, 1500)
    expect(lastTo()[1].x).toBe(390)
    lastTo()[1].onComplete?.()
    expect(onVolver).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('un tap durante la salida comprometida no la cancela: el chat sigue volviendo', async () => {
    const { w, cuerpo, onVolver } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 150, 0, 40)
    ptr('pointermove', cuerpo, 300, 0, 80)
    ptr('pointerup', cuerpo, 300, 0, 90)
    expect(lastTo()[1].x).toBe(390)
    ptr('pointerdown', cuerpo, 50, 50, 120)
    ptr('pointerup', cuerpo, 50, 50, 140)
    expect(lastTo()[1].x).toBe(390)
    lastTo()[1].onComplete?.()
    expect(onVolver).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('pointercancel nunca cierra, aunque pase de la mitad con velocidad', async () => {
    const { w, root, cuerpo, onVolver } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 150, 0, 40)
    ptr('pointermove', cuerpo, 300, 0, 80)
    ptr('pointercancel', cuerpo, 300, 0, 90)
    expect(lastTo()[1].x).toBe(0)
    lastTo()[1].onComplete?.()
    expect(onVolver).not.toHaveBeenCalled()
    expect(x(root)).toBe(0)
    w.unmount()
  })

  it('un flick corto con inercia vuelve por proyección', async () => {
    const { w, cuerpo } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 30, 0, 30)
    ptr('pointermove', cuerpo, 70, 0, 70)
    ptr('pointerup', cuerpo, 70, 0, 80)
    expect(lastTo()[1].x).toBe(390)
    w.unmount()
  })

  it('si el dedo se frenó antes de soltar la velocidad es cero y no vuelve', async () => {
    const { w, cuerpo } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 30, 0, 30)
    ptr('pointermove', cuerpo, 70, 0, 70)
    ptr('pointerup', cuerpo, 70, 0, 600)
    expect(lastTo()[1].x).toBe(0)
    w.unmount()
  })

  it('al salir hereda la velocidad: duración y curva salen de resorte', async () => {
    const { w, cuerpo } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 60, 0, 30)
    ptr('pointermove', cuerpo, 140, 0, 60)
    ptr('pointerup', cuerpo, 140, 0, 65)
    const a = lastTo()[1]
    expect(typeof a.ease).toBe('function')
    expect(a.duration).toBeGreaterThanOrEqual(0.22)
    expect(a.duration).toBeLessThanOrEqual(0.5)
    expect(a.duration).not.toBe(0.28)
    w.unmount()
  })

  it('al apoyar el dedo mata el tween en curso y sigue desde donde está', async () => {
    const { w, root, cuerpo } = setup()
    await nextTick()
    xs.set(root, 120)
    ptr('pointerdown', cuerpo, 0, 0, 0)
    expect(killMock).toHaveBeenCalledWith(root)
    ptr('pointermove', cuerpo, 40, 0, 100)
    expect(x(root)).toBe(160)
    w.unmount()
  })

  it('agarrado a mitad de camino y soltado sin arrastrar vuelve a 0', async () => {
    const { w, root, cuerpo, onVolver } = setup()
    await nextTick()
    xs.set(root, 120)
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointerup', cuerpo, 0, 0, 50)
    expect(lastTo()[1].x).toBe(0)
    expect(onVolver).not.toHaveBeenCalled()
    w.unmount()
  })

  it('ignora escritorio, mouse, zonas con scroll propio y gestos verticales', async () => {
    const d = setup({ desktop: true })
    await nextTick()
    ptr('pointerdown', d.cuerpo, 0, 0, 0)
    ptr('pointermove', d.cuerpo, 300, 0, 50)
    ptr('pointerup', d.cuerpo, 300, 0, 60)
    d.w.unmount()
    const m = setup()
    await nextTick()
    ptr('pointerdown', m.cuerpo, 0, 0, 0, 'mouse')
    ptr('pointermove', m.cuerpo, 300, 0, 50, 'mouse')
    ptr('pointerup', m.cuerpo, 300, 0, 60, 'mouse')
    ptr('pointerdown', m.tabla, 0, 0, 100)
    ptr('pointermove', m.tabla, 300, 0, 150)
    ptr('pointerup', m.tabla, 300, 0, 160)
    ptr('pointerdown', m.cuerpo, 0, 0, 200)
    ptr('pointermove', m.cuerpo, 20, 200, 250)
    ptr('pointerup', m.cuerpo, 20, 200, 260)
    expect(toMock).not.toHaveBeenCalled()
    m.w.unmount()
  })

  it('en modo suave no anima: deja en 0 y cierra si corresponde', async () => {
    soft.v = true
    const { w, root, cuerpo, onVolver } = setup()
    await nextTick()
    ptr('pointerdown', cuerpo, 0, 0, 0)
    ptr('pointermove', cuerpo, 300, 0, 500)
    ptr('pointerup', cuerpo, 300, 0, 520)
    expect(toMock).not.toHaveBeenCalled()
    expect(x(root)).toBe(0)
    expect(onVolver).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('al volver a 0 con el dedo yendo hacia el origen dura menos que si empuja hacia afuera', async () => {
    const { w, cuerpo } = setup()
    await nextTick()
    const dur = (hacia: boolean) => {
      ptr('pointerdown', cuerpo, 0, 0, 0)
      ptr('pointermove', cuerpo, 100, 0, 100)
      ptr('pointermove', cuerpo, hacia ? 60 : 140, 0, 130)
      ptr('pointercancel', cuerpo, hacia ? 60 : 140, 0, 135)
      return lastTo()[1].duration!
    }
    expect(dur(true)).toBeLessThan(dur(false))
    w.unmount()
  })
})
