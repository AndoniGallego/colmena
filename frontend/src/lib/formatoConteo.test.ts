import { describe, expect, it } from 'vitest'
import { formatoConteo } from './formatoConteo'

describe('formatoConteo', () => {
  it('muestra el número tal cual hasta 999', () => {
    expect(formatoConteo(0)).toBe('0')
    expect(formatoConteo(1)).toBe('1')
    expect(formatoConteo(999)).toBe('999')
  })
  it('pasa a 999+ desde 1000', () => {
    expect(formatoConteo(1000)).toBe('999+')
    expect(formatoConteo(1234)).toBe('999+')
  })
  it('no devuelve negativos ni decimales raros', () => {
    expect(formatoConteo(-3)).toBe('0')
    expect(formatoConteo(4.7)).toBe('4')
  })
})
