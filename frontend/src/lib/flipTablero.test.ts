import { describe, expect, it } from 'vitest'
import { deltasFlip, vivos } from './flipTablero'

describe('deltasFlip: cuánto corre cada tarjeta, solo en vertical', () => {
  it('devuelve antes - después para las que se movieron', () => {
    const antes = new Map([['a', 0], ['b', 200]])
    const despues = new Map([['a', 150], ['b', 0]])
    expect(deltasFlip(antes, despues)).toEqual(new Map([['a', -150], ['b', 200]]))
  })

  it('ignora las que no se movieron (menos de medio píxel)', () => {
    const antes = new Map([['a', 10], ['b', 40.2]])
    const despues = new Map([['a', 10], ['b', 40]])
    expect(deltasFlip(antes, despues).size).toBe(0)
  })

  it('ignora las que entran o salen', () => {
    const antes = new Map([['a', 0], ['sale', 100]])
    const despues = new Map([['a', 50], ['entra', 0]])
    expect([...deltasFlip(antes, despues).keys()]).toEqual(['a'])
  })
})

describe('vivos: no anima lo que ya no está en la página', () => {
  it('saca los nulos y los nodos desconectados', () => {
    const conectado = { isConnected: true } as Element
    const suelto = { isConnected: false } as Element
    expect(vivos([conectado, null, suelto, undefined])).toEqual([conectado])
  })
})
