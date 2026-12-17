import { describe, expect, it } from 'vitest'
import { anillosDeSalida } from './notchAcciones'

// Las acciones del panel salen de una celda del panal que existe: si su celda preferida está vacía, de la ocupada más
// cercana a su lado, y si no hay ninguna, del núcleo (-1). Celdas: 0 arriba a la derecha y sigue el reloj.
describe('anillosDeSalida', () => {
  it('con el panal lleno, cada una sale de su celda (Colmena arriba a la izquierda, Meet arriba a la derecha)', () => {
    expect(anillosDeSalida(['colmena', 'meet'], [0, 1, 2, 3, 4, 5])).toEqual({ colmena: 5, meet: 0 })
  })

  it('con celdas vacías, sale de una ocupada de su lado', () => {
    expect(anillosDeSalida(['colmena', 'meet'], [1, 4])).toEqual({ colmena: 4, meet: 1 })
    expect(anillosDeSalida(['colmena', 'meet'], [2, 3])).toEqual({ colmena: 3, meet: 2 })
  })

  it('sin sesiones, todas del núcleo', () => {
    expect(anillosDeSalida(['colmena', 'meet'], [])).toEqual({ colmena: -1, meet: -1 })
  })

  it('una sola sesión: todas de esa celda', () => {
    expect(anillosDeSalida(['colmena', 'meet'], [4])).toEqual({ colmena: 4, meet: 4 })
  })
})
