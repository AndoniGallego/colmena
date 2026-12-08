import { afterEach, describe, expect, it } from 'vitest'
import { crearSocketVivo, usarFabricaSocket, type FabricaSocket } from './socketVivo'

describe('socketVivo', () => {
  afterEach(() => usarFabricaSocket(null))

  it('usa la fábrica reemplazada', () => {
    const falso = { close() {}, onopen: null, onmessage: null, onclose: null, onerror: null }
    let url = ''
    const f: FabricaSocket = (u) => {
      url = u
      return falso
    }
    usarFabricaSocket(f)
    expect(crearSocketVivo('ws://x/y')).toBe(falso)
    expect(url).toBe('ws://x/y')
  })

  it('por defecto crea un WebSocket real', () => {
    const creadas: string[] = []
    const Orig = globalThis.WebSocket
    globalThis.WebSocket = class {
      constructor(u: string) {
        creadas.push(u)
      }
    } as unknown as typeof WebSocket
    try {
      crearSocketVivo('ws://z/w')
    } finally {
      globalThis.WebSocket = Orig
    }
    expect(creadas).toEqual(['ws://z/w'])
  })
})
