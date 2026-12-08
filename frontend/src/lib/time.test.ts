import { afterEach, describe, expect, it } from 'vitest'
import { ago, clock, fechaLarga } from './time'
import { cambiarPreferencia } from '../i18n'

const T0 = Date.parse('2026-12-04T15:00:00Z')
const antes = (s: number) => new Date(T0 - s * 1000).toISOString()

afterEach(() => cambiarPreferencia('es'))

describe('ago', () => {
  it('en castellano queda como siempre', () => {
    expect(ago(antes(10), T0)).toBe('recién')
    expect(ago(antes(5 * 60), T0)).toBe('hace 5 min')
    expect(ago(antes(65 * 60), T0)).toBe('hace 1 h 5 min')
    expect(ago(antes(8 * 3600), T0)).toBe('hace 8 h')
    expect(ago(antes(30 * 3600), T0)).toBe('ayer')
    expect(ago(antes(3 * 86400), T0)).toBe('hace 3 días')
    expect(ago(null, T0)).toBe('')
  })
  it('en inglés', () => {
    cambiarPreferencia('en')
    expect(ago(antes(10), T0)).toBe('just now')
    expect(ago(antes(5 * 60), T0)).toBe('5 min ago')
    expect(ago(antes(65 * 60), T0)).toBe('1 h 5 min ago')
    expect(ago(antes(8 * 3600), T0)).toBe('8 h ago')
    expect(ago(antes(30 * 3600), T0)).toBe('yesterday')
    expect(ago(antes(3 * 86400), T0)).toBe('3 days ago')
  })
})

describe('clock y fechaLarga siguen el idioma', () => {
  it('usan la etiqueta regional del idioma activo', () => {
    const iso = '2026-12-04T15:07:00Z'
    const es = fechaLarga(iso, { month: 'long' })
    cambiarPreferencia('en')
    expect(fechaLarga(iso, { month: 'long' })).toBe('December')
    expect(es).toBe('diciembre')
    expect(clock(T0)).toBe(new Date(T0).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }))
  })
})
