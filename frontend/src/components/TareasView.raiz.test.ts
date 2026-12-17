import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('TareasView', () => {
  it('tiene una sola raíz (App.vue la envuelve en <Transition>) y las hojas teleportadas van dentro de ella', () => {
    const src = readFileSync(new URL('./TareasView.vue', import.meta.url).pathname, 'utf8')
    const tpl = src.slice(src.indexOf('<template>'))
    const cierre = tpl.indexOf('  </ViewFrame>')
    expect(cierre).toBeGreaterThan(0)
    expect(tpl.indexOf('<TareaForm')).toBeLessThan(cierre)
    expect(tpl.indexOf('<TerminalPinSheet')).toBeLessThan(cierre)
  })
})
