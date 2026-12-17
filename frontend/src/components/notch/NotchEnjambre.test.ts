// @vitest-environment jsdom
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearCtxFalso } from '../../lib/ctxFalso'
import type { AbejaSesion } from '../../lib/enjambreLugares'

const estado = await vi.hoisted(async () => ({ soft: (await import('vue')).ref(false) }))

vi.mock('../../motion', () => ({
  isSoft: () => estado.soft.value,
  soft: estado.soft,
}))

const ab = (lugar: number, est: AbejaSesion['estado']): AbejaSesion => ({
  lugar,
  session_id: `s${lugar}`,
  pane_id: `terminal_${lugar}`,
  estado: est,
  desdeMs: est === 'te-toca' ? 1000 : null,
  urgente: false,
})

let colaRaf: Map<number, FrameRequestCallback>
let idRaf: number
let ahora: number
let raf: ReturnType<typeof vi.fn>
let caf: ReturnType<typeof vi.fn>
let ctx: ReturnType<typeof crearCtxFalso>
let app: App | null

function cuadros(n: number) {
  for (let i = 0; i < n; i++) {
    const pend = [...colaRaf.entries()]
    colaRaf.clear()
    if (!pend.length) return
    ahora += 1000 / 60
    for (const [, cb] of pend) cb(ahora)
  }
}

async function montar(props: Record<string, unknown>) {
  const { default: NotchEnjambre } = await import('./NotchEnjambre.vue')
  const p = reactive({ abejas: [] as AbejaSesion[], urgente: false, live: true, resumen: '2 Trabajando', ...props })
  const el = document.createElement('div')
  document.body.appendChild(el)
  app = createApp({ render: () => h(NotchEnjambre, p as any) })
  app.mount(el)
  await nextTick()
  return { el, p, canvas: el.querySelector('canvas')! }
}

describe('NotchEnjambre', () => {
  beforeEach(() => {
    vi.resetModules()
    estado.soft.value = false
    colaRaf = new Map()
    idRaf = 0
    ahora = 0
    app = null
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
    ctx = crearCtxFalso()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx.ctx) as any)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
  })

  afterEach(() => {
    app?.unmount()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  // La colmena es de 50×50; el lienzo sangra 10 px por lado (margen negativo) para que el resplandor no se corte.
  it('colmena de 50×50 con sangría para el resplandor, y el DPR', async () => {
    const { canvas } = await montar({ abejas: [ab(0, 'trabajando')] })
    expect(canvas.style.width).toBe('70px')
    expect(canvas.style.height).toBe('70px')
    expect(canvas.style.margin).toBe('-10px')
    expect(canvas.width).toBe(70 * 2)
    expect(canvas.height).toBe(70 * 2)
  })

  it('etiqueta accesible', async () => {
    const { cambiarPreferencia } = await import('../../i18n')
    cambiarPreferencia('es')
    const { canvas, p } = await montar({ abejas: [ab(0, 'trabajando')], resumen: '1 Trabajando' })
    expect(canvas.getAttribute('role')).toBe('img')
    expect(canvas.getAttribute('aria-label')).toBe('Enjambre: 1 Trabajando')
    p.abejas = []
    await nextTick()
    expect(canvas.getAttribute('aria-label')).toBe('Sin sesiones')
  })

  it('soft pinta un cuadro y no agenda rAF', async () => {
    estado.soft.value = true
    await montar({ abejas: [ab(0, 'trabajando'), ab(1, 'te-toca')] })
    expect(raf).not.toHaveBeenCalled()
    expect(ctx.cuenta('fill')).toBeGreaterThan(0)
  })

  // Cerrado es el logo: seis celdas de fondo en gris tenue, el núcleo y encima las celdas de las sesiones activas.
  /** Los rellenos del último cuadro pintado. */
  const rellenos = () => {
    const desde = ctx.llamadas.map((l) => l.fn).lastIndexOf('clearRect')
    return ctx.llamadas.slice(desde).filter((l) => l.fn === 'fill').map((l) => String(l.relleno))
  }
  const rgb = (c: string) => /rgba?\((\d+),(\d+),(\d+)/.exec(c)!.slice(1).map(Number)

  it('cerrado: el panal del logo con las activas encendidas (reposo y te toca quedan en el fondo)', async () => {
    await montar({ abejas: [ab(0, 'trabajando'), ab(1, 'tranquila'), ab(2, 'te-toca'), ab(3, 'termino')], live: false, cerrado: true })
    // 6 de fondo + núcleo + trabajando + terminó.
    expect(rellenos()).toHaveLength(9)
    expect(ctx.cuenta('stroke')).toBe(0)
    expect(ctx.cuenta('fillText')).toBe(0)
  })

  it('cerrado: el núcleo es la tinta del logo y, si alguien espera, miel', async () => {
    const { p } = await montar({ abejas: [ab(0, 'trabajando')], live: false, cerrado: true })
    const nucleo = () => rgb(rellenos()[6])
    const [r, g, b] = nucleo()
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(16)
    expect(r).toBeGreaterThan(200)
    p.abejas = [ab(0, 'trabajando'), ab(1, 'te-toca')]
    await nextTick()
    const [r2, g2, b2] = rgb(rellenos()[6])
    expect(r2).toBeGreaterThan(g2)
    expect(g2).toBeGreaterThan(b2 + 40)
  })

  it('cerrado: mientras alguien trabaja el bucle sigue (la luz de la ronda); en reposo duerme', async () => {
    const { p } = await montar({ abejas: [ab(0, 'trabajando')], cerrado: true })
    cuadros(60 * 3)
    expect(colaRaf.size).toBe(1)
    p.abejas = [ab(0, 'tranquila')]
    await nextTick()
    cuadros(60 * 8)
    expect(colaRaf.size).toBe(0)
  })

  it('abierto: cada sesión es su avatar en su celda, también las de reposo', async () => {
    await montar({ abejas: [ab(0, 'trabajando'), ab(1, 'tranquila'), ab(2, 'te-toca')], live: false, cerrado: false })
    // 6 de fondo + núcleo + tres avatares.
    expect(rellenos()).toHaveLength(10)
  })

  it('dibuja celdas llenas del panal: sin círculos ni bordes', async () => {
    await montar({ abejas: [ab(0, 'trabajando'), ab(1, 'tranquila')], live: false })
    expect(ctx.cuenta('arc')).toBe(0)
    expect(ctx.cuenta('stroke')).toBe(0)
    expect(ctx.cuenta('arcTo')).toBeGreaterThanOrEqual(2 * 6)
    expect(ctx.cuenta('fill')).toBeGreaterThanOrEqual(2)
  })

  it('un latido pedido al centro (-1) despierta el bucle: late el núcleo', async () => {
    const { p } = await montar({ abejas: [] })
    cuadros(60 * 2)
    expect(colaRaf.size).toBe(0)
    ;(p as Record<string, unknown>).latido = { lugar: -1, n: 1 }
    await nextTick()
    expect(colaRaf.size).toBe(1)
  })

  it('un latido pedido despierta el bucle dormido y hace latir ese anillo', async () => {
    const { p } = await montar({ abejas: [ab(0, 'tranquila'), ab(2, 'tranquila')] })
    cuadros(60 * 8)
    expect(colaRaf.size).toBe(0)
    ;(p as Record<string, unknown>).latido = { lugar: 2, n: 1 }
    await nextTick()
    expect(colaRaf.size).toBe(1)
  })

  it('con otro lado, el lienzo y los anillos se escalan', async () => {
    const { p, canvas } = await montar({ abejas: [ab(0, 'tranquila')] })
    expect(canvas.style.width).toBe('70px')
    ;(p as Record<string, unknown>).lado = 68
    await nextTick()
    expect(canvas.style.width).toBe('88px')
    expect(canvas.width).toBe(88 * Math.min(2, window.devicePixelRatio || 1))
  })

  it('live=false no agenda rAF', async () => {
    await montar({ abejas: [ab(0, 'trabajando')], live: false })
    expect(raf).not.toHaveBeenCalled()
    expect(ctx.cuenta('fill')).toBeGreaterThan(0)
  })

  it('pestaña oculta corta el bucle y al volver lo retoma', async () => {
    await montar({ abejas: [ab(0, 'trabajando')] })
    expect(colaRaf.size).toBe(1)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(caf).toHaveBeenCalled()
    expect(colaRaf.size).toBe(0)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(colaRaf.size).toBe(1)
  })

  it('duerme en reposo y se despierta cuando cambian las sesiones', async () => {
    const { p } = await montar({ abejas: [ab(0, 'tranquila'), ab(1, 'tranquila'), ab(2, 'tranquila')] })
    cuadros(60 * 8)
    expect(colaRaf.size).toBe(0)
    p.abejas = [ab(0, 'tranquila'), ab(1, 'trabajando'), ab(2, 'tranquila')]
    await nextTick()
    expect(colaRaf.size).toBe(1)
    cuadros(60)
    expect(colaRaf.size).toBe(1)
  })

  // El rAF llega a 60 (o más) por segundo; el enjambre pinta a 30, que alcanza para el movimiento y cuesta la mitad.
  it('pinta a lo sumo 30 cuadros por segundo aunque el rAF venga a 60', async () => {
    await montar({ abejas: [ab(0, 'trabajando'), ab(1, 'trabajando')] })
    cuadros(10)
    const antes = ctx.cuenta('clearRect')
    cuadros(60)
    const pintados = ctx.cuenta('clearRect') - antes
    expect(pintados).toBeGreaterThanOrEqual(28)
    expect(pintados).toBeLessThanOrEqual(31)
    expect(colaRaf.size).toBe(1)
  })

  it('desmontar limpia el rAF y el listener', async () => {
    const quitar = vi.spyOn(document, 'removeEventListener')
    await montar({ abejas: [ab(0, 'trabajando')] })
    app!.unmount()
    app = null
    expect(caf).toHaveBeenCalled()
    expect(quitar).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })

  it('lee los colores de los tokens y avisa si falta uno', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    document.documentElement.style.setProperty('--st-working', '#010203')
    document.documentElement.style.setProperty('--miel', 'ámbar')
    await montar({ abejas: [ab(0, 'trabajando')], live: false })
    // El relleno es el pastel del token: el token leído (casi negro) da un color bastante más oscuro que el de respaldo.
    const { colorCelda, COLORES_RESPALDO } = await import('../../lib/anillo')
    const [r, g, b] = colorCelda([1, 2, 3], 1).map((x) => x | 0)
    expect(colorCelda(COLORES_RESPALDO.trabajando, 1)[0]).toBeGreaterThan(r + 40)
    expect(ctx.llamadas.some((l) => l.fn === 'fill' && String(l.relleno).startsWith(`rgba(${r},${g},${b},`))).toBe(true)
    expect(warn).toHaveBeenCalled()
    document.documentElement.style.removeProperty('--st-working')
    document.documentElement.style.removeProperty('--miel')
  })
})
