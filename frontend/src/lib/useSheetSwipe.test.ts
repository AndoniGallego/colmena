// @vitest-environment jsdom
import { defineComponent, h, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

type St = { y: number; yPercent: number; entering: boolean }
const state = new Map<HTMLElement, St>()
const st = (el: HTMLElement): St => {
  if (!state.has(el)) state.set(el, { y: 0, yPercent: 0, entering: false })
  return state.get(el)!
}
const render = (el: HTMLElement) => {
  const s = st(el)
  el.style.transform = [s.yPercent ? `translateY(${s.yPercent}%)` : '', s.y ? `translateY(${s.y}px)` : ''].filter(Boolean).join(' ')
}
const assign = (el: HTMLElement, v: { y?: number; yPercent?: number }) => {
  if (v.y !== undefined) st(el).y = v.y
  if (v.yPercent !== undefined) st(el).yPercent = v.yPercent
  render(el)
}
/** Entrada a medias de una hoja (yPercent 100 -> 0): si alguien la mata, queda donde estaba. */
function entrar(el: HTMLElement, at: number) {
  Object.assign(st(el), { yPercent: at, entering: true })
  render(el)
}
function terminarEntrada(el: HTMLElement) {
  if (st(el).entering) assign(el, { yPercent: 0 })
  st(el).entering = false
}
const gsapTo = vi.fn((el: HTMLElement, v: { y?: number; onComplete?: () => void }) => {
  assign(el, v)
  v.onComplete?.()
  return { kill: vi.fn() }
})
vi.mock('../motion', () => ({
  gsap: {
    set: (el: HTMLElement, v: { y?: number; yPercent?: number }) => assign(el, v),
    to: (el: HTMLElement, v: { y?: number; onComplete?: () => void }) => gsapTo(el, v),
    quickSetter: (el: HTMLElement, prop: 'y') => (val: number) => assign(el, { [prop]: val }),
    getProperty: (el: HTMLElement) => st(el).y,
    killTweensOf: (el: HTMLElement) => {
      st(el).entering = false
    },
    isTweening: () => false,
  },
  isSoft: () => false,
}))

const { useSheetSwipe } = await import('./useSheetSwipe')

function setup(onCloseImpl?: (panel: HTMLElement) => void, opts?: { direccion?: 'abajo' | 'arriba'; activo?: () => boolean }, alto = 400) {
  let panelRef: HTMLElement | null = null
  const onClose = vi.fn(() => onCloseImpl?.(panelRef!))
  const Comp = defineComponent({
    setup() {
      const panel = ref<HTMLElement | null>(null)
      useSheetSwipe(panel, onClose, opts)
      return () => h('section', { ref: panel }, [h('i', { class: 'sheet-grip' }), h('button', { class: 'dentro' }), h('p', { class: 'cuerpo' })])
    },
  })
  const w = mount(Comp, { attachTo: document.body })
  const panel = w.element as HTMLElement
  panelRef = panel
  Object.defineProperty(panel, 'offsetHeight', { value: alto })
  return { w, panel, onClose, grip: panel.querySelector('.sheet-grip') as HTMLElement }
}

function ptr(type: string, target: Element, y: number, t: number, id = 1) {
  const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
  Object.assign(e, { pointerId: id, clientY: y, clientX: 0, pointerType: 'touch', isPrimary: true })
  Object.defineProperty(e, 'timeStamp', { value: t })
  target.dispatchEvent(e)
}

describe('useSheetSwipe', () => {
  it('arrastrar más de la mitad del alto despacio desde la barrita cierra', async () => {
    const { grip, onClose, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 100, 400)
    ptr('pointermove', grip, 210, 800)
    ptr('pointerup', grip, 210, 1200)
    expect(onClose).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('arrastrar despacio el 30% ya no alcanza: la proyección manda', async () => {
    const { grip, onClose, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 60, 400)
    ptr('pointermove', grip, 120, 800)
    ptr('pointerup', grip, 120, 1200)
    expect(onClose).not.toHaveBeenCalled()
    w.unmount()
  })

  it('un tirón de poco recorrido pero con inercia cierra por proyección', async () => {
    const { grip, onClose, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 40, 40)
    ptr('pointermove', grip, 80, 80)
    ptr('pointerup', grip, 80, 90)
    expect(onClose).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('al volver sin cerrar el tween sale con la velocidad del dedo, no con una duración fija', async () => {
    const { grip, w } = setup()
    await nextTick()
    gsapTo.mockClear()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 20, 40)
    ptr('pointermove', grip, 40, 80)
    ptr('pointermove', grip, 20, 120)
    ptr('pointerup', grip, 20, 130)
    const [, v] = gsapTo.mock.calls[0] as unknown as [HTMLElement, { y: number; duration: number; ease: unknown }]
    expect(v.y).toBe(0)
    expect(typeof v.ease).toBe('function')
    expect(v.duration).not.toBe(0.3)
    expect(v.duration).toBeGreaterThanOrEqual(0.22)
    expect(v.duration).toBeLessThanOrEqual(0.5)
    w.unmount()
  })

  it('agarrar de nuevo mata el tween que venía volviendo', async () => {
    const kill = vi.fn()
    gsapTo.mockImplementationOnce((el: HTMLElement) => {
      assign(el, { y: 20 })
      return { kill }
    })
    const { grip, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 20, 400)
    ptr('pointerup', grip, 20, 800)
    ptr('pointerdown', grip, 0, 900)
    expect(kill).toHaveBeenCalled()
    w.unmount()
  })

  it('un tirón corto y lento vuelve y no cierra', async () => {
    const { grip, onClose, panel, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 40, 800)
    expect(panel.style.transform).toBe('translateY(40px)')
    ptr('pointerup', grip, 40, 1600)
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
    w.unmount()
  })

  it('un flick rápido cierra aunque recorra poco', async () => {
    const { grip, onClose, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 30, 20)
    ptr('pointermove', grip, 70, 60)
    ptr('pointerup', grip, 70, 70)
    expect(onClose).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('un flick rápido cierra una hoja alta aunque la proyección no llegue a la mitad', async () => {
    const { grip, onClose, w } = setup(undefined, undefined, 700)
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 40, 36)
    ptr('pointermove', grip, 80, 73)
    ptr('pointerup', grip, 80, 75)
    expect(onClose).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('en una hoja alta un arrastre corto y lento sigue sin cerrar', async () => {
    const { grip, onClose, w } = setup(undefined, undefined, 700)
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 40, 400)
    ptr('pointermove', grip, 80, 800)
    ptr('pointerup', grip, 80, 810)
    expect(onClose).not.toHaveBeenCalled()
    w.unmount()
  })

  it('hacia arriba no cierra y hay resistencia', async () => {
    const { grip, onClose, panel, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 300, 0)
    ptr('pointermove', grip, 0, 50)
    expect(parseFloat(panel.style.transform.replace('translateY(', ''))).toBeGreaterThan(-60)
    ptr('pointerup', grip, 0, 100)
    expect(onClose).not.toHaveBeenCalled()
    w.unmount()
  })

  it('no arranca desde un botón ni desde el cuerpo', async () => {
    const { panel, onClose, w } = setup()
    await nextTick()
    for (const sel of ['.dentro', '.cuerpo']) {
      const t = panel.querySelector(sel) as Element
      ptr('pointerdown', t, 0, 0)
      ptr('pointermove', t, 300, 50)
      ptr('pointerup', t, 300, 100)
    }
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
    w.unmount()
  })

  it('agarrar la hoja mientras entra no la deja corrida: la entrada termina y el arrastre va por GSAP', async () => {
    const { grip, onClose, panel, w } = setup()
    await nextTick()
    entrar(panel, 6)
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 40, 800)
    expect(st(panel).y).toBe(40)
    ptr('pointerup', grip, 40, 1600)
    terminarEntrada(panel)
    expect(onClose).not.toHaveBeenCalled()
    expect(st(panel).yPercent).toBe(0)
    expect(st(panel).y).toBe(0)
    w.unmount()
  })

  it('un flick que se frena antes de soltar no cierra', async () => {
    const { grip, onClose, w } = setup()
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 30, 20)
    ptr('pointermove', grip, 70, 60)
    ptr('pointerup', grip, 70, 500)
    expect(onClose).not.toHaveBeenCalled()
    w.unmount()
  })

  it('si la hoja se va con una transición CSS sigue bajando en vez de volver', async () => {
    const { grip, onClose, panel, w } = setup((p) => p.parentElement!.classList.add('sheet-leave-active'))
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 100, 400)
    ptr('pointermove', grip, 220, 800)
    ptr('pointerup', grip, 220, 1200)
    expect(onClose).toHaveBeenCalledTimes(1)
    await nextTick()
    expect(st(panel).y).toBe(400)
    const salida = gsapTo.mock.calls.at(-1) as unknown as [HTMLElement, { duration: number; ease: unknown }]
    expect(typeof salida[1].ease).toBe('function')
    expect(salida[1].duration).not.toBe(0.2)
    w.unmount()
  })
})

describe('useSheetSwipe velocidad y agarre', () => {
  it('al volver, el dedo yendo hacia 0 dura menos que si empuja hacia abajo', async () => {
    const { grip, w } = setup()
    await nextTick()
    const dur = (hacia: boolean) => {
      gsapTo.mockClear()
      ptr('pointerdown', grip, 0, 0)
      ptr('pointermove', grip, 100, 100)
      ptr('pointermove', grip, hacia ? 60 : 140, 130)
      ptr('pointercancel', grip, hacia ? 60 : 140, 135)
      return (gsapTo.mock.calls[0] as unknown as [HTMLElement, { duration: number }])[1].duration
    }
    expect(dur(true)).toBeLessThan(dur(false))
    w.unmount()
  })

  it('agarrar a mitad de la vuelta sigue desde donde está, sin saltar a 0', async () => {
    const { grip, panel, w } = setup()
    await nextTick()
    assign(panel, { y: 120 })
    ptr('pointerdown', grip, 500, 0)
    ptr('pointermove', grip, 510, 50)
    expect(st(panel).y).toBe(130)
    w.unmount()
  })
})

describe('useSheetSwipe direccion arriba (opt-in)', () => {
  it('arrastrar hacia arriba cierra y el panel sigue al dedo hacia arriba', async () => {
    const { grip, onClose, panel, w } = setup(undefined, { direccion: 'arriba' })
    await nextTick()
    ptr('pointerdown', grip, 300, 0)
    ptr('pointermove', grip, 240, 400)
    expect(panel.style.transform).toBe('translateY(-60px)')
    ptr('pointermove', grip, 80, 800)
    ptr('pointerup', grip, 80, 1200)
    expect(onClose).toHaveBeenCalledTimes(1)
    w.unmount()
  })

  it('arrastrar hacia abajo no cierra', async () => {
    const { grip, onClose, w } = setup(undefined, { direccion: 'arriba' })
    await nextTick()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 120, 400)
    ptr('pointerup', grip, 120, 800)
    expect(onClose).not.toHaveBeenCalled()
    w.unmount()
  })

  it('con activo() en falso no arranca', async () => {
    const { grip, onClose, panel, w } = setup(undefined, { direccion: 'arriba', activo: () => false })
    await nextTick()
    ptr('pointerdown', grip, 300, 0)
    ptr('pointermove', grip, 100, 400)
    ptr('pointerup', grip, 100, 800)
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
    w.unmount()
  })
})
