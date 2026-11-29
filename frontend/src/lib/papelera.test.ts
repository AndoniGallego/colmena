import { afterEach, describe, expect, it, vi } from 'vitest'
import { cuandoFue, dosPasos, textoDescarte, tituloEntrada } from './papelera'

describe('textoDescarte', () => {
  it('una parte, un archivo entero o varios', () => {
    expect(textoDescarte([{ path: 'src/b.ts', hunks: ['aaaaaaaaaaaa'] }])).toBe('Descarté una parte de b.ts')
    expect(textoDescarte([{ path: 'src/b.ts', hunks: ['a', 'b'] }])).toBe('Descarté 2 partes de b.ts')
    expect(textoDescarte([{ path: 'src/b.ts' }])).toBe('Descarté b.ts')
    expect(textoDescarte([{ path: 'a' }, { path: 'b' }, { path: 'c' }])).toBe('Descarté 3 archivos')
  })
})

describe('tituloEntrada', () => {
  it('nombra el archivo, la parte o cuántos más', () => {
    expect(tituloEntrada({ rutas: ['src/a.ts'], items: [{ path: 'src/a.ts', hunks: 1, nuevo: false }] })).toBe('Una parte de src/a.ts')
    expect(tituloEntrada({ rutas: ['n.txt'], items: [{ path: 'n.txt', hunks: null, nuevo: true }] })).toBe('n.txt')
    expect(tituloEntrada({ rutas: ['a', 'b', 'c'], items: [] })).toBe('a y 2 más')
    expect(tituloEntrada({ rutas: [], items: [] })).toBe('(sin archivos)')
  })
})

describe('cuandoFue', () => {
  const ahora = 1_700_000_000_000
  it('recién, minutos, horas y días', () => {
    expect(cuandoFue(ahora / 1000 - 20, ahora)).toBe('recién')
    expect(cuandoFue(ahora / 1000 - 5 * 60, ahora)).toBe('hace 5 min')
    expect(cuandoFue(ahora / 1000 - 3 * 3600, ahora)).toBe('hace 3 h')
    expect(cuandoFue(ahora / 1000 - 2 * 86400, ahora)).toBe('hace 2 días')
    expect(cuandoFue(ahora / 1000 - 86400, ahora)).toBe('hace 1 día')
  })
})

describe('dosPasos', () => {
  afterEach(() => vi.useRealTimers())

  it('el primer toque arma, el segundo confirma y se desarma', () => {
    const d = dosPasos(3000)
    expect(d.tocar('x')).toBe(false)
    expect(d.armado.value).toBe('x')
    expect(d.tocar('x')).toBe(true)
    expect(d.armado.value).toBe('')
  })

  it('tocar otra cosa rearma esa, no confirma', () => {
    const d = dosPasos(3000)
    d.tocar('x')
    expect(d.tocar('y')).toBe(false)
    expect(d.armado.value).toBe('y')
  })

  it('se desarma solo pasado el tiempo y con cancelar', () => {
    vi.useFakeTimers()
    const d = dosPasos(3000)
    d.tocar('x')
    vi.advanceTimersByTime(3001)
    expect(d.armado.value).toBe('')
    d.tocar('x')
    d.cancelar()
    expect(d.armado.value).toBe('')
    expect(d.tocar('x')).toBe(false)
  })
})
