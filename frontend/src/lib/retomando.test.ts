import { describe, expect, it } from 'vitest'
import { pillConRetomando } from './retomando'

describe('pillConRetomando', () => {
  it('bloqueada y recién aprobada: ya dice Trabajando, sin píldora intermedia', () => {
    expect(pillConRetomando({ status: 'necesita' }, true)).toEqual({ status: 'trabajando' })
  })
  it('sin aprobar queda como está', () => {
    expect(pillConRetomando({ status: 'necesita' }, false)).toEqual({ status: 'necesita' })
  })
  it('si ya no espera al usuario, manda el estado real', () => {
    expect(pillConRetomando({ status: 'trabajando' }, true)).toEqual({ status: 'trabajando' })
    expect(pillConRetomando({ status: 'trabada' }, true)).toEqual({ status: 'trabada' })
  })
})
