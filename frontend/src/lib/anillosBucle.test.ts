// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearCtxFalso } from './ctxFalso'

let colaRaf: Map<number, FrameRequestCallback>
let idRaf: number
let ahora: number
let raf: ReturnType<typeof vi.fn>
let caf: ReturnType<typeof vi.fn>
let ctxs: Map<HTMLCanvasElement, ReturnType<typeof crearCtxFalso>>
let ios: { cb: IntersectionObserverCallback; vistos: Set<Element> }[]

function cuadros(n: number) {
  for (let i = 0; i < n; i++) {
    const pend = [...colaRaf.entries()]
    colaRaf.clear()
    if (!pend.length) return
    ahora += 1000 / 60
    for (const [, cb] of pend) cb(ahora)
  }
}

function verse(cv: Element, si: boolean) {
  for (const o of ios) if (o.vistos.has(cv)) o.cb([{ target: cv, isIntersecting: si } as unknown as IntersectionObserverEntry], {} as IntersectionObserver)
}

const lienzo = () => document.body.appendChild(document.createElement('canvas'))
const pintados = (cv: HTMLCanvasElement) => ctxs.get(cv)!.cuenta('clearRect')

let soltar: (() => void)[] = []

// Cada registro se suelta al final: si no, el módulo de un test viejo queda escuchando la visibilidad.
async function bucle() {
  const b = await import('./anillosBucle')
  const registrar = b.registrarAnillo
  return {
    ...b,
    registrarAnillo: (...a: Parameters<typeof registrar>) => {
      const r = registrar(...a)
      soltar.push(() => r.soltar())
      return r
    },
  }
}

describe('bucle compartido de los avatares-anillo', () => {
  beforeEach(() => {
    vi.resetModules()
    colaRaf = new Map()
    idRaf = 0
    ahora = 0
    ctxs = new Map()
    ios = []
    raf = vi.fn((cb: FrameRequestCallback) => {
      idRaf++
      colaRaf.set(idRaf, cb)
      return idRaf
    })
    caf = vi.fn((id: number) => {
      colaRaf.delete(id)
    })
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', caf)
    vi.stubGlobal('devicePixelRatio', 2)
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        o: { cb: IntersectionObserverCallback; vistos: Set<Element> }
        constructor(cb: IntersectionObserverCallback) {
          this.o = { cb, vistos: new Set() }
          ios.push(this.o)
        }
        observe(el: Element) {
          this.o.vistos.add(el)
        }
        unobserve(el: Element) {
          this.o.vistos.delete(el)
        }
        disconnect() {
          this.o.vistos.clear()
        }
      },
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      if (!ctxs.has(this)) ctxs.set(this, crearCtxFalso())
      return ctxs.get(this)!.ctx
    } as never)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.documentElement.removeAttribute('data-theme')
  })

  afterEach(() => {
    for (const f of soltar) f()
    soltar = []
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('arma el lienzo con sangría y DPR, y lo pinta al registrarlo', async () => {
    const b = await bucle()
    const cv = lienzo()
    b.registrarAnillo(cv, { id: 'terminal_1', estado: 'nada', urgente: false, px: 16 })
    expect(cv.style.width).toBe('22px')
    expect(cv.style.margin).toBe('-3px')
    expect(cv.width).toBe(44)
    expect(pintados(cv)).toBe(1)
    const c28 = lienzo()
    b.registrarAnillo(c28, { id: 'terminal_2', estado: 'nada', urgente: false, px: 28 })
    expect(c28.style.width).toBe('36px')
    expect(c28.style.margin).toBe('-4px')
  })

  it('un solo rAF para muchos avatares que trabajan', async () => {
    const b = await bucle()
    const cvs = Array.from({ length: 12 }, () => lienzo())
    cvs.forEach((cv, i) => b.registrarAnillo(cv, { id: `terminal_${i}`, estado: 'trabajando', urgente: false, px: 16 }))
    cvs.forEach((cv) => verse(cv, true))
    expect(ios).toHaveLength(1)
    cuadros(30)
    expect(colaRaf.size).toBe(1)
    for (const cv of cvs) expect(pintados(cv)).toBeGreaterThan(5)
  })

  it('los avatares chicos (hasta 20 px) se pintan a 15 cuadros por segundo; los grandes, a 30', async () => {
    const b = await bucle()
    const c16 = lienzo()
    const c28 = lienzo()
    b.registrarAnillo(c16, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    b.registrarAnillo(c28, { id: 'terminal_2', estado: 'trabajando', urgente: false, px: 28 })
    verse(c16, true)
    verse(c28, true)
    const p16 = pintados(c16)
    const p28 = pintados(c28)
    cuadros(120)
    expect(pintados(c16) - p16).toBeGreaterThanOrEqual(26)
    expect(pintados(c16) - p16).toBeLessThanOrEqual(42)
    expect(pintados(c28) - p28).toBeGreaterThanOrEqual(55)
  })

  it('un registro nuevo de un ser que ya existe le aplica su estado', async () => {
    const b = await bucle()
    const c1 = lienzo()
    b.registrarAnillo(c1, { id: 'terminal_1', estado: 'nada', urgente: false, px: 16 })
    verse(c1, true)
    cuadros(120)
    const c2 = lienzo()
    b.registrarAnillo(c2, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    verse(c2, true)
    cuadros(30)
    expect(colaRaf.size).toBe(1)
    expect(pintados(c2)).toBeGreaterThan(5)
  })

  it('duerme en reposo y se despierta cuando cambia el estado', async () => {
    const b = await bucle()
    const cv = lienzo()
    const r = b.registrarAnillo(cv, { id: 'terminal_1', estado: 'nada', urgente: false, px: 20 })
    verse(cv, true)
    cuadros(120)
    expect(colaRaf.size).toBe(0)
    r.actualizar('trabajando', false)
    expect(colaRaf.size).toBe(1)
    cuadros(60)
    expect(colaRaf.size).toBe(1)
  })

  it('fuera de vista no se mueve ni pinta', async () => {
    const b = await bucle()
    const visto = lienzo()
    const oculto = lienzo()
    b.registrarAnillo(visto, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    b.registrarAnillo(oculto, { id: 'terminal_2', estado: 'trabajando', urgente: false, px: 16 })
    verse(visto, true)
    verse(oculto, false)
    cuadros(30)
    expect(pintados(oculto)).toBe(1)
    expect(pintados(visto)).toBeGreaterThan(5)
    verse(visto, false)
    cuadros(5)
    expect(colaRaf.size).toBe(0)
  })

  it('pinta a lo sumo 30 cuadros por segundo aunque el rAF venga a 60', async () => {
    const b = await bucle()
    const cv = lienzo()
    b.registrarAnillo(cv, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 28 })
    verse(cv, true)
    cuadros(10)
    const antes = pintados(cv)
    cuadros(60)
    const n = pintados(cv) - antes
    expect(n).toBeGreaterThanOrEqual(28)
    expect(n).toBeLessThanOrEqual(31)
  })

  it('pestaña oculta corta el bucle y al volver lo retoma', async () => {
    const b = await bucle()
    const cv = lienzo()
    b.registrarAnillo(cv, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    verse(cv, true)
    expect(colaRaf.size).toBe(1)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(colaRaf.size).toBe(0)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(colaRaf.size).toBe(1)
  })

  it('quieto (soft o reduced-motion): pinta un cuadro y no agenda rAF', async () => {
    const b = await bucle()
    b.fijarQuieto(true)
    const cv = lienzo()
    const r = b.registrarAnillo(cv, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    verse(cv, true)
    r.actualizar('tetoca', true)
    expect(raf).not.toHaveBeenCalled()
    expect(pintados(cv)).toBeGreaterThanOrEqual(2)
    b.fijarQuieto(false)
    expect(colaRaf.size).toBe(1)
  })

  it('el mismo pane en dos lugares es el mismo ser', async () => {
    const b = await bucle()
    const fila = lienzo()
    const chat = lienzo()
    b.registrarAnillo(fila, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    const r = b.registrarAnillo(chat, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 20 })
    expect(b.estadoBucle()).toMatchObject({ seres: 1, lienzos: 2 })
    r.soltar()
    expect(b.estadoBucle()).toMatchObject({ seres: 1, lienzos: 1 })
  })

  it('soltar el último corta el rAF y saca los listeners', async () => {
    const quitar = vi.spyOn(document, 'removeEventListener')
    const b = await bucle()
    const cv = lienzo()
    const r = b.registrarAnillo(cv, { id: 'terminal_1', estado: 'trabajando', urgente: false, px: 16 })
    verse(cv, true)
    r.soltar()
    expect(colaRaf.size).toBe(0)
    expect(quitar).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
    expect(b.estadoBucle()).toMatchObject({ seres: 0, lienzos: 0, corriendo: false })
  })

  it('el gris del reposo cambia con el tema: medio sobre oscuro, claro sobre fondo claro', async () => {
    const b = await bucle()
    const cv = lienzo()
    b.registrarAnillo(cv, { id: 'terminal_1', estado: 'nada', urgente: false, px: 28 })
    const gris = () => Number(/rgba?\((\d+)/.exec(String(ctxs.get(cv)!.llamadas.filter((l) => l.fn === 'fill').at(-1)!.relleno))![1])
    expect(gris()).toBeLessThan(130)
    document.documentElement.setAttribute('data-theme', 'light')
    await new Promise((r) => setTimeout(r, 0))
    expect(gris()).toBeGreaterThan(150)
    document.documentElement.removeAttribute('data-theme')
  })

  it('en el notch (negro en los dos temas) el tema claro no cambia el gris', async () => {
    const b = await bucle()
    document.documentElement.classList.add('notch')
    document.documentElement.setAttribute('data-theme', 'light')
    const cv = lienzo()
    b.registrarAnillo(cv, { id: 'terminal_1', estado: 'nada', urgente: false, px: 28 })
    await new Promise((r) => setTimeout(r, 0))
    const gris = Number(/rgba?\((\d+)/.exec(String(ctxs.get(cv)!.llamadas.filter((l) => l.fn === 'fill').at(-1)!.relleno))![1])
    expect(gris).toBeLessThan(130)
    document.documentElement.classList.remove('notch')
    document.documentElement.removeAttribute('data-theme')
  })

  it('a 16 px el mono tiene más contraste que a 28', async () => {
    const b = await bucle()
    const c16 = lienzo()
    const c28 = lienzo()
    b.registrarAnillo(c16, { id: 'terminal_1', estado: 'nada', urgente: false, px: 16 })
    b.registrarAnillo(c28, { id: 'terminal_1', estado: 'nada', urgente: false, px: 28 })
    const minimo = (cv: HTMLCanvasElement) =>
      Math.min(...ctxs.get(cv)!.llamadas.filter((l) => l.fn === 'fill').map((l) => Number(/rgba?\(\d+,(\d+)/.exec(String(l.relleno))?.[1] ?? 999)))
    expect(minimo(c16)).toBeGreaterThan(minimo(c28))
  })
})
