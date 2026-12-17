// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import DemoAviso from './DemoAviso.vue'

enableAutoUnmount(afterEach)

describe('aviso de la demo', () => {
  beforeEach(() => sessionStorage.clear())

  it('se puede cerrar para que no tape el chat y no vuelve en la misma visita', async () => {
    const w = mount(DemoAviso)
    expect(w.find('aside.demo').exists()).toBe(true)
    await w.get('button.demo-cerrar').trigger('click')
    expect(w.find('aside.demo').exists()).toBe(false)
    w.unmount()
    expect(mount(DemoAviso).find('aside.demo').exists()).toBe(false)
  })

  it('en el celu ocupa su propio lugar arriba en el flujo: no es fijo y no tapa el header ni la barra', async () => {
    const css = (await import('./DemoAviso.vue?raw')).default
    const celu = css.match(/@media \(max-width: 768px\)\s*\{\s*\.demo\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(celu).toMatch(/position:\s*static/)
    expect(celu).toMatch(/width:\s*100%/)
    expect(celu).not.toMatch(/position:\s*fixed/)
  })

  it('en el celu las zonas táctiles no se salen del aviso hacia los controles vecinos', async () => {
    const css = (await import('./DemoAviso.vue?raw')).default
    const bloque = css.slice(css.indexOf('@media (max-width: 768px)'))
    expect(bloque).toMatch(/\.demo-link::before[^}]*inset:\s*0\b/)
    expect(bloque).toMatch(/\.demo-cerrar::before[^}]*inset:\s*0\b/)
  })

  it('el botón de cerrar tiene nombre accesible', () => {
    expect(mount(DemoAviso).get('button.demo-cerrar').attributes('aria-label')).toBeTruthy()
  })
})
