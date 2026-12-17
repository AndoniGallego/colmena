import { describe, expect, it } from 'vitest'
import { pillConRetomando } from './retomando'

describe('pillConRetomando', () => {
  it('bloqueada y recién aprobada: estado intermedio Retomando…, no Bloqueado', () => {
    expect(pillConRetomando({ status: 'necesita' }, true)).toEqual({ status: 'trabajando', label: 'Retomando…' })
  })
  it('sin aprobar queda como está', () => {
    expect(pillConRetomando({ status: 'necesita' }, false)).toEqual({ status: 'necesita' })
  })
  it('si ya no espera al usuario, manda el estado real', () => {
    expect(pillConRetomando({ status: 'trabajando' }, true)).toEqual({ status: 'trabajando' })
    expect(pillConRetomando({ status: 'trabada' }, true)).toEqual({ status: 'trabada' })
  })
})
