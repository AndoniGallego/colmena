import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crearCtxFalso } from './ctxFalso'
import {
  caminoCelda,
  COLORES_RESPALDO,
  dibujarAnillo,
  firmaDe,
  firmaDeSemilla,
  poseFija,
  rgbDeHex,
  semillaDe,
  TOKEN_ESTADO,
  type EstadoAnillo,
  type OpcionesAnillo,
  type PoseAnillo,
} from './anillo'

const rgbDe = (s: unknown): [number, number, number] | null => {
  const m = /^rgba?\((\d+),(\d+),(\d+)/.exec(String(s))
  return m ? [+m[1], +m[2], +m[3]] : null
}

function dibujar(estado: EstadoAnillo, opt: OpcionesAnillo = {}, cambios: Partial<PoseAnillo> = {}, id = 'p1', R = 8) {
  const f = crearCtxFalso()
  const pose = { ...poseFija(firmaDe(id), estado, COLORES_RESPALDO[estado], 3), ...cambios }
  dibujarAnillo(f.ctx, 20, 20, R, pose, opt)
  const trazos = f.llamadas.filter((l) => l.fn === 'stroke')
  return { f, trazos, colores: trazos.map((l) => rgbDe(l.trazo)).filter((c): c is [number, number, number] => !!c) }
}

describe('firma', () => {
  it('es determinística y sale de la semilla del id', () => {
    expect(firmaDe('terminal_3')).toEqual(firmaDe('terminal_3'))
    expect(firmaDe('terminal_3')).toEqual(firmaDeSemilla(semillaDe('terminal_3')))
    expect(semillaDe('terminal_3')).toBeGreaterThanOrEqual(0)
    expect(Number.isInteger(semillaDe('terminal_3'))).toBe(true)
  })

  it('cambia con el id y queda en los rangos del boceto', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `terminal_${i}`)
    const firmas = ids.map(firmaDe)
    expect(new Set(firmas.map((f) => f.lobulos)).size).toBeGreaterThan(2)
    for (const f of firmas) {
      expect(f.lobulos).toBeGreaterThanOrEqual(2)
      expect(f.lobulos).toBeLessThanOrEqual(5)
      expect(f.grosor).toBeGreaterThanOrEqual(0.05)
      expect(f.grosor).toBeLessThanOrEqual(0.085)
    }
    expect(firmaDe('a')).not.toEqual(firmaDe('b'))
  })
})

describe('dibujarAnillo (celda del panal)', () => {
  const vertices = (f: ReturnType<typeof crearCtxFalso>) => f.llamadas.filter((l) => l.fn === 'arcTo').map((l) => [l.args[0], l.args[1]] as [number, number])
  const rellenos = (f: ReturnType<typeof crearCtxFalso>) => f.llamadas.filter((l) => l.fn === 'fill')
  const rgbRelleno = (l: { relleno?: unknown }) => rgbDe(l.relleno)!
  const alfa = (s: unknown) => Number(/,([\d.]+)\)$/.exec(String(s))?.[1] ?? 1)
  const radio = (f: ReturnType<typeof crearCtxFalso>) => Math.max(...vertices(f).map(([x, y]) => Math.hypot(x - 20, y - 20)))
  const saturacion = ([r, g, b]: number[]) => Math.max(r, g, b) - Math.min(r, g, b)

  it('es un hexágono con punta arriba, como las celdas del logo', () => {
    const { f } = dibujar('nada', {}, {}, 'p1', 10)
    const v = vertices(f).slice(0, 6)
    expect(v).toHaveLength(6)
    for (const [x, y] of v) expect(Math.hypot(x - 20, y - 20)).toBeCloseTo(10, 5)
    expect(v.some(([x, y]) => Math.abs(x - 20) < 1e-6 && Math.abs(y - 10) < 1e-6)).toBe(true)
    expect(v.some(([x, y]) => Math.abs(x - 20) < 1e-6 && Math.abs(y - 30) < 1e-6)).toBe(true)
  })

  it('es lleno: un solo relleno opaco y ningún borde', () => {
    for (const e of ['nada', 'trabajando', 'tetoca', 'termino'] as const) {
      const { f, trazos } = dibujar(e, {}, {}, 'p1', 12)
      expect(trazos).toHaveLength(0)
      expect(rellenos(f)).toHaveLength(1)
      expect(alfa(rellenos(f)[0].relleno)).toBe(1)
    }
  })

  it('en reposo es gris sólido y sin brillo', () => {
    const { f } = dibujar('nada', {}, {}, 'p1', 12)
    expect(saturacion(rgbRelleno(rellenos(f)[0]))).toBeLessThan(14)
    expect(f.llamadas.every((l) => !l.sombra)).toBe(true)
  })

  it('con estado es pastel (más claro y menos saturado que el token) y brilla con su mismo color', () => {
    for (const e of ['trabajando', 'tetoca', 'termino'] as const) {
      const { f } = dibujar(e, {}, {}, 'p1', 12)
      const l = rellenos(f)[0]
      const [r, g, b] = rgbRelleno(l)
      const token = COLORES_RESPALDO[e]
      expect(r + g + b).toBeGreaterThan(token[0] + token[1] + token[2])
      expect(saturacion([r, g, b])).toBeLessThan(saturacion([...token]))
      expect(l.sombra).toBeGreaterThan(0)
      expect(rgbDe(l.colorSombra)).toEqual([r, g, b])
    }
  })

  it('te toca es miel y late: crece con el pulso y con el tiempo', () => {
    const quieto = dibujar('tetoca', {}, { pulso: 0, lean: 0 }, 'p1', 10)
    const [r, g, b] = rgbRelleno(rellenos(quieto.f)[0])
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(b)
    const latiendo = dibujar('tetoca', {}, { pulso: 1, lean: 0 }, 'p1', 10)
    expect(radio(latiendo.f)).toBeGreaterThan(radio(quieto.f))
    const radios = [0, 0.2, 0.4, 0.6].map((t) => radio(dibujar('tetoca', {}, { t, pulso: 0 }, 'p1', 10).f))
    expect(Math.max(...radios) - Math.min(...radios)).toBeGreaterThan(0.4)
  })

  it('trabajando respira apenas; en reposo no se mueve', () => {
    const radios = (e: EstadoAnillo) => [0, 0.5, 1, 1.5, 2].map((t) => radio(dibujar(e, {}, { t, pulso: 0 }, 'p1', 10).f))
    const trab = radios('trabajando')
    expect(Math.max(...trab) - Math.min(...trab)).toBeGreaterThan(0.1)
    expect(Math.max(...trab)).toBeLessThan(10 * 1.05)
    const nada = radios('nada')
    expect(Math.max(...nada) - Math.min(...nada)).toBeLessThan(1e-9)
  })

  it('en tema claro usa el token tal cual (más hondo), sin brillo ni mezcla aditiva', () => {
    const { f } = dibujar('trabajando', { claro: true }, {}, 'p1', 12)
    expect(rgbRelleno(rellenos(f)[0])).toEqual([...COLORES_RESPALDO.trabajando])
    expect(f.llamadas.every((l) => !l.sombra)).toBe(true)
    expect(f.ctx.globalCompositeOperation).toBe('source-over')
  })

  it('barato: sin shadowBlur, con un halo tenue más grande debajo', () => {
    const { f } = dibujar('trabajando', { barato: true }, {}, 'p1', 8)
    expect(f.llamadas.every((l) => !l.sombra)).toBe(true)
    const rs = rellenos(f)
    expect(rs).toHaveLength(2)
    expect(alfa(rs[0].relleno)).toBeLessThan(0.3)
    expect(alfa(rs[1].relleno)).toBe(1)
  })

  it('a 16 px el gris del reposo tiene más contraste', () => {
    const gris = (contraste: number) => rgbRelleno(rellenos(dibujar('nada', { contraste }).f)[0])[1]
    expect(gris(1)).toBeGreaterThan(gris(0))
  })

  it('opacidad 0 no dibuja nada', () => {
    const { f } = dibujar('trabajando', {}, { opacidad: 0 })
    expect(f.llamadas.filter((l) => l.fn === 'stroke' || l.fn === 'fill')).toHaveLength(0)
  })

  it('deja el globalAlpha, la sombra y la mezcla como estaban', () => {
    const { f } = dibujar('trabajando', {}, { opacidad: 0.5 })
    expect(f.ctx.globalAlpha).toBe(1)
    expect(f.ctx.shadowBlur).toBe(0)
    expect(f.ctx.globalCompositeOperation).toBe('source-over')
  })
})

describe('caminoCelda', () => {
  it('traza la misma celda (punta arriba) para el fondo y el centro del panal', () => {
    const f = crearCtxFalso()
    caminoCelda(f.ctx, 32, 32, 10)
    const v = f.llamadas.filter((l) => l.fn === 'arcTo').map((l) => [l.args[0], l.args[1]] as [number, number])
    expect(v).toHaveLength(6)
    expect(v.some(([x, y]) => Math.abs(x - 32) < 1e-6 && Math.abs(y - 22) < 1e-6)).toBe(true)
  })
})

describe('poseFija', () => {
  it('lleva el color y la apertura de cada estado', () => {
    const f = firmaDe('x')
    expect(poseFija(f, 'nada', COLORES_RESPALDO.nada, 0)).toMatchObject({ c: 0, glow: 0 })
    expect(poseFija(f, 'trabajando', COLORES_RESPALDO.trabajando, 0)).toMatchObject({ c: 1, abre: 1 })
    expect(poseFija(f, 'tetoca', COLORES_RESPALDO.tetoca, 0)).toMatchObject({ c: 1, lean: 1 })
  })

  it('gira con el tiempo', () => {
    const f = firmaDe('x')
    expect(poseFija(f, 'trabajando', COLORES_RESPALDO.trabajando, 2).giro).not.toBe(poseFija(f, 'trabajando', COLORES_RESPALDO.trabajando, 1).giro)
  })
})

describe('tokens', () => {
  it('cada estado tiene su token y rgbDeHex los lee', () => {
    expect(TOKEN_ESTADO).toEqual({ nada: '--st-idle', trabajando: '--st-working', tetoca: '--miel', termino: '--st-done' })
    expect(rgbDeHex(' #6ad6f2')).toEqual([106, 214, 242])
    expect(() => rgbDeHex('azul')).toThrow()
  })

  it('los de respaldo son los del tema oscuro de base.css', () => {
    const base = readFileSync(new URL('../styles/base.css', import.meta.url).pathname, 'utf8')
    const oscuro = /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/.exec(base)![1]
    for (const [estado, token] of Object.entries(TOKEN_ESTADO)) {
      const hex = new RegExp(`${token}:\\s*(#[0-9a-f]{6})`, 'i').exec(oscuro)![1]
      expect(COLORES_RESPALDO[estado as EstadoAnillo]).toEqual(rgbDeHex(hex))
    }
  })

  it('sin imports (lo copia el overlay)', () => {
    const src = readFileSync(new URL('./anillo.ts', import.meta.url).pathname, 'utf8')
    expect(src).not.toMatch(/^import /m)
  })
})
