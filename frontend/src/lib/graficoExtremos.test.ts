import { describe, expect, it } from 'vitest'
import { escala, etiquetasVisibles, GRAFICO_LIMITES, margenEje, MARGEN_EJE_MIN, numeroEje, toGrafico } from './grafico'

const barras = (valores: number[]) => ({ tipo: 'barras', titulo: 'T', etiquetas: valores.map((_, i) => `e${i}`), series: [{ valores }] })

describe('grafico: valores extremos', () => {
  it('rechaza valores por encima del tope', () => {
    expect(GRAFICO_LIMITES.valor).toBe(1e15)
    expect(toGrafico(barras([1e15]))).not.toBeNull()
    expect(toGrafico(barras([1.7e308]))).toBeNull()
    expect(toGrafico({ ...barras([1e308, 1e308]), tipo: 'torta' })).toBeNull()
  })
  it('escala cae en 1 si la base no es positiva y finita', () => {
    expect(escala(5e-324)).toBe(1)
    expect(escala(Infinity)).toBe(1)
    expect(escala(NaN)).toBe(1)
    expect(escala(87)).toBe(100)
  })
})

describe('numeroEje', () => {
  it('compacta los números grandes', () => {
    expect(numeroEje(1_500_000, 'en', 2_000_000)).toBe('1.5M')
    expect(numeroEje(750_000, 'en', 1_500_000)).toBe('750K')
  })
  it('elige los decimales según el tope', () => {
    expect(numeroEje(0.0075, 'en', 0.015)).toBe('0.0075')
    expect(numeroEje(0.015, 'en', 0.015)).toBe('0.015')
    expect(numeroEje(0, 'en', 0.015)).toBe('0')
    expect(numeroEje(0.5, 'en', 1)).toBe('0.5')
    expect(numeroEje(50, 'en', 100)).toBe('50')
  })
  it('no redondea el tope cuando la mitad no llega a mil', () => {
    expect(numeroEje(1500, 'en', 1500)).toBe('1.5K')
    expect(numeroEje(750, 'en', 1500)).toBe('750')
    expect(numeroEje(1250, 'en', 2500)).toBe('1.25K')
    expect(numeroEje(2500, 'en', 2500)).toBe('2.5K')
  })
})

describe('etiquetasVisibles', () => {
  it('muestra todas hasta 8 y una sí y otra no de ahí en adelante', () => {
    expect(etiquetasVisibles(8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(etiquetasVisibles(9)).toEqual([0, 2, 4, 6, 8])
    expect(etiquetasVisibles(12)).toEqual([0, 2, 4, 6, 8, 11])
  })
  it('la última siempre se escribe, sacando la anterior si se pisan', () => {
    expect(etiquetasVisibles(10)).toEqual([0, 2, 4, 6, 9])
    for (let n = 1; n <= 12; n++) expect(etiquetasVisibles(n).at(-1)).toBe(n - 1)
  })
})

describe('numeroEje con valores diminutos', () => {
  it('usa notación científica corta cuando la mitad es menor a 1e-3', () => {
    expect(numeroEje(0, 'en', 1.5e-8)).toBe('0')
    expect(numeroEje(7.5e-9, 'en', 1.5e-8)).toBe('7.5E-9')
    expect(numeroEje(1.5e-8, 'en', 1.5e-8)).toBe('1.5E-8')
    expect(numeroEje(5e-13, 'en', 1e-12)).toBe('5E-13')
    expect(numeroEje(1e-12, 'en', 1e-12)).toBe('1E-12')
  })
  it('no cambia lo de 1e-3 para arriba', () => {
    expect(numeroEje(0.0075, 'en', 0.015)).toBe('0.0075')
    expect(numeroEje(0.5, 'en', 1)).toBe('0.5')
  })
})

describe('margenEje', () => {
  const marcas = (tope: number, locale: string) => [0, tope / 2, tope].map((v) => numeroEje(v, locale, tope))
  const ancho = (m: string[]) => Math.max(...m.map((x) => x.length)) * 6.5 + 6

  it('con en y marcas cortas queda el mínimo actual', () => {
    expect(MARGEN_EJE_MIN).toBe(36)
    expect(margenEje(['0', '50', '100'])).toBe(36)
  })
  it.each([2500, 1.5e10, 0.0025])('en es alcanza para el texto con tope %s', (tope) => {
    const m = marcas(tope, 'es')
    expect(margenEje(m)).toBeGreaterThanOrEqual(ancho(m))
    expect(margenEje(m)).toBeGreaterThanOrEqual(MARGEN_EJE_MIN)
  })
  it('crece con el texto más largo', () => {
    expect(margenEje(['0', '1,25 mil', '2,5 mil'])).toBeGreaterThan(36)
  })
})
