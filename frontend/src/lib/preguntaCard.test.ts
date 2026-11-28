import { describe, expect, it } from 'vitest'
import {
  toPreguntaRef,
} from './preguntaCard'

describe('toPreguntaRef', () => {
  it('acepta sig y campos opcionales', () => {
    expect(toPreguntaRef({ sig: 'abc', recomendada: 'Sí', porque: 'Es lo más seguro' })).toEqual({
      sig: 'abc',
      recomendada: 'Sí',
      porque: 'Es lo más seguro',
    })
    expect(toPreguntaRef({ sig: 'x' })).toEqual({ sig: 'x' })
  })

  it('sin sig válido devuelve null', () => {
    expect(toPreguntaRef(null)).toBeNull()
    expect(toPreguntaRef({})).toBeNull()
    expect(toPreguntaRef({ sig: '  ' })).toBeNull()
  })
})

