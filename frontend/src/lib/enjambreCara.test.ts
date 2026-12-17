import { describe, expect, it } from 'vitest'
import { caraDelNotch } from './enjambreCara'

describe('caraDelNotch', () => {
  it('checking da cargando', () => {
    expect(caraDelNotch('checking', true)).toEqual({ tipo: 'cargando' })
  })
  it('ready con conexión en vivo da el enjambre vivo', () => {
    expect(caraDelNotch('ready', true)).toEqual({ tipo: 'enjambre', live: true })
    expect(caraDelNotch('ready', false)).toEqual({ tipo: 'enjambre', live: false })
  })
  it.each(['offline', 'login', 'forbidden'] as const)('%s da el enjambre quieto', (auth) => {
    expect(caraDelNotch(auth, true)).toEqual({ tipo: 'enjambre', live: false })
  })
})
