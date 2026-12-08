import { describe, expect, it } from 'vitest'
import { proyectar, resorte, velocidad } from './fisicaGesto'

describe('proyectar', () => {
  it('suma lo que seguiría corriendo el dedo (vel en px/ms, k en segundos)', () => {
    expect(proyectar(100, 1)).toBeCloseTo(100 + 1 * 1000 * 0.18)
    expect(proyectar(100, 0)).toBe(100)
    expect(proyectar(100, -0.5, 0.2)).toBeCloseTo(0)
  })
})

describe('velocidad', () => {
  it('es la pendiente de los últimos ~80 ms', () => {
    const m = [
      { t: 0, p: 0 },
      { t: 20, p: 30 },
      { t: 60, p: 70 },
    ]
    expect(velocidad(m)).toBeGreaterThan(1)
    expect(velocidad(m)).toBeLessThan(1.3)
  })
  it('ignora lo anterior a la ventana', () => {
    const m = [
      { t: 0, p: 0 },
      { t: 10, p: 500 },
      { t: 200, p: 500 },
      { t: 240, p: 540 },
    ]
    expect(velocidad(m)).toBeCloseTo(1)
  })
  it('da 0 si el dedo se frenó antes de soltar', () => {
    const m = [
      { t: 0, p: 0 },
      { t: 40, p: 40 },
    ]
    expect(velocidad(m, 500)).toBe(0)
    expect(velocidad(m, 60)).toBeCloseTo(1)
  })
  it('da 0 con menos de dos muestras o sin avance de tiempo', () => {
    expect(velocidad([])).toBe(0)
    expect(velocidad([{ t: 5, p: 5 }])).toBe(0)
    expect(velocidad([{ t: 5, p: 0 }, { t: 5, p: 9 }])).toBe(0)
  })
  it('conserva el signo', () => {
    expect(velocidad([{ t: 0, p: 100 }, { t: 40, p: 60 }])).toBeCloseTo(-1)
  })
})

describe('resorte', () => {
  it('arranca con la pendiente del dedo: ease(e)/e ~ vel*duration/distancia', () => {
    const { duration, ease } = resorte(0, 300, 0.6)
    const e = 0.001
    expect(ease(e) / e).toBeCloseTo((0.6 * duration * 1000) / 300, 1)
  })
  it('empieza en 0, termina en 1 y no se pasa', () => {
    const { ease } = resorte(0, 300, 1.2)
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    for (let i = 0; i <= 100; i++) expect(ease(i / 100)).toBeLessThanOrEqual(1 + 1e-9)
  })
  it('más velocidad, menos duración; siempre entre 0.22 y 0.5 s', () => {
    const lento = resorte(0, 300, 0.1).duration
    const rapido = resorte(0, 300, 1.5).duration
    expect(rapido).toBeLessThan(lento)
    for (const [d, v] of [[0, 0], [5, 0], [2000, 0], [300, 5], [300, -2]] as const) {
      const { duration } = resorte(0, d, v)
      expect(duration).toBeGreaterThanOrEqual(0.22)
      expect(duration).toBeLessThanOrEqual(0.5)
    }
  })
  it('una velocidad contra el destino no empuja hacia atrás', () => {
    const { ease } = resorte(0, 300, -2)
    expect(ease(0.01)).toBeGreaterThanOrEqual(0)
  })
  it('sin distancia no divide por cero', () => {
    const { ease } = resorte(50, 50, 1)
    expect(Number.isFinite(ease(0.5))).toBe(true)
  })
})
