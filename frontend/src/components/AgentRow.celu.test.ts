import { describe, expect, it } from 'vitest'
import css from './AgentRow.vue?raw'

describe('AgentRow en el celular (390): el título no se corta por el meta', () => {
  const bloque = /@media \(max-width: 480px\) \{([^}]*\}[^}]*)*?\n\}/.exec(css)?.[0] ?? ''
  it('la primera línea es del título y el resto envuelve a la segunda', () => {
    expect(bloque).toMatch(/\.line1 \{[^}]*flex-wrap: wrap/)
    expect(bloque).toMatch(/\.tlink,[^}]*flex: 1 1 calc\(100% - 26px\)/)
  })
})
