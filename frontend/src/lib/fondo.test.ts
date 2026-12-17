import { describe, expect, it } from 'vitest'
import { mostrarMeta, rotuloTarea } from './fondo'

describe('fondo', () => {
  it('rótulo de la tarea', () => {
    expect(rotuloTarea({ id: '1', tipo: 'agente', texto: 'auditoría', desde: 1 })).toBe('Un agente · auditoría')
  })
})

describe('mostrarMeta', () => {
  const nada = { pide: false, pill: false, doing: false, mr: false, otroKind: false, abejas: false }
  it('no muestra la fila si no hay nada', () => {
    expect(mostrarMeta(nada)).toBe(false)
  })
  it('muestra la fila con abejas aunque la píldora esté oculta', () => {
    expect(mostrarMeta({ ...nada, abejas: true })).toBe(true)
  })
  it('muestra la fila con cualquiera de los otros datos', () => {
    for (const k of ['pide', 'pill', 'doing', 'mr', 'otroKind'] as const) expect(mostrarMeta({ ...nada, [k]: true })).toBe(true)
  })
})
