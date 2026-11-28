import { beforeEach, describe, expect, it } from 'vitest'
import { estaOculto, mostrar, ocultar, ocultos } from './ocultos'

beforeEach(() => {
  ocultos.value = new Set()
})

describe('ocultos por tipo', () => {
  it('el mismo id en otro tipo no se esconde', () => {
    ocultar('nota', 'x')
    expect(estaOculto('nota', 'x')).toBe(true)
    expect(estaOculto('tarea', 'x')).toBe(false)
    expect(estaOculto('biblioteca', 'x')).toBe(false)
  })

  it('mostrar solo suelta el de ese tipo', () => {
    ocultar('nota', 'x')
    ocultar('tarea', 'x')
    mostrar('nota', 'x')
    expect(estaOculto('nota', 'x')).toBe(false)
    expect(estaOculto('tarea', 'x')).toBe(true)
  })
})
