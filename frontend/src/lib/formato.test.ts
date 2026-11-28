import { describe, expect, it } from 'vitest'
import { clip, fmtTokens, formatClock, formatSize, pad2, plural } from './formato'

describe('formato', () => {
  it('pad2 rellena a dos dígitos', () => {
    expect(pad2(7)).toBe('07')
    expect(pad2(12)).toBe('12')
  })

  it('formatClock: minutos y segundos, sin negativos', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(9.9)).toBe('0:09')
    expect(formatClock(75)).toBe('1:15')
    expect(formatClock(120)).toBe('2:00')
    expect(formatClock(-3)).toBe('0:00')
  })

  it('formatSize usa la unidad más cercana y no deja ".0"', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(900)).toBe('900 B')
    expect(formatSize(2048)).toBe('2 KB')
    expect(formatSize(1536)).toBe('2 KB')
    expect(formatSize(3 * 1024 * 1024)).toBe('3 MB')
    expect(formatSize(1.5 * 1024 * 1024)).toBe('1.5 MB')
  })

  it('clip recorta con puntos suspensivos y descarta lo que no es texto', () => {
    expect(clip('  hola  ', 10)).toBe('hola')
    expect(clip('abcdefghij', 5)).toBe('abcd…')
    expect(clip(42, 10)).toBe('')
    expect(clip(null, 10)).toBe('')
  })

  it('plural cuenta y concuerda', () => {
    expect(plural(1, 'archivo', 'archivos')).toBe('1 archivo')
    expect(plural(0, 'archivo', 'archivos')).toBe('0 archivos')
    expect(plural(3, 'archivo', 'archivos')).toBe('3 archivos')
  })

  it('fmtTokens: un solo formato pegado', () => {
    expect([fmtTokens(999), fmtTokens(1500), fmtTokens(179_402), fmtTokens(1_000_000), fmtTokens(1_500_000), fmtTokens(22_618)]).toEqual(['999', '2k', '179k', '1M', '1,5M', '23k'])
    expect(fmtTokens(640_000)).toBe('640k')
    expect(fmtTokens(2_000_000)).toBe('2M')
  })
})

describe('fmtTokens con decimales', () => {
  it('redondea por debajo de mil', () => {
    expect(fmtTokens(12.6)).toBe('13')
  })
})
