import { describe, expect, it } from 'vitest'
import { ordenarConHijas } from './notchHijas'

const n = (session_id: string, madre: string | null = null) => ({ session_id, madre })
const ver = (l: ReturnType<typeof ordenarConHijas<{ session_id: string; madre: string | null }>>) =>
  l.map((x) => `${x.nivel}:${x.sesion.session_id}`)

describe('ordenarConHijas', () => {
  it('sin madres deja el orden y nivel 0', () => {
    expect(ver(ordenarConHijas([n('a'), n('b')]))).toEqual(['0:a', '0:b'])
  })

  it('cada hija va justo después de su madre', () => {
    expect(ver(ordenarConHijas([n('a'), n('b'), n('h1', 'a'), n('h2', 'a')]))).toEqual(['0:a', '1:h1', '1:h2', '0:b'])
  })

  it('nietas con nivel 2', () => {
    expect(ver(ordenarConHijas([n('n', 'h'), n('h', 'a'), n('a')]))).toEqual(['0:a', '1:h', '2:n'])
  })

  it('si la madre no está en la lista, queda en su lugar con nivel 0', () => {
    expect(ver(ordenarConHijas([n('x'), n('h', 'afuera')]))).toEqual(['0:x', '0:h'])
  })

  it('no pierde, duplica ni se cuelga con ciclos', () => {
    const r = ordenarConHijas([n('a', 'b'), n('b', 'a'), n('c')])
    expect(r.map((x) => x.sesion.session_id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('una sesión que es su propia madre queda en nivel 0', () => {
    expect(ver(ordenarConHijas([n('a', 'a')]))).toEqual(['0:a'])
  })
})
