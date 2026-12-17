// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const to = vi.fn(() => ({ kill() {} }))
vi.mock('../../motion', () => ({
  gsap: { set() {}, killTweensOf() {}, to: (...a: unknown[]) => to(...(a as [])), fromTo: () => ({}) },
  isSoft: () => false,
}))
vi.mock('../../state/notch', () => ({
  puente: () => ({ enPrograma: false, tamano() {}, forma() {}, arrastrar() {} }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({ duracionEnCurso: () => null, ATRIBUTO_SALIENDO: 'data-saliendo' }))

import NotchPill from './NotchPill.vue'

const escalasDeLaCara = (cara: Element) =>
  to.mock.calls.filter((c) => (c as unknown[])[0] === cara && 'scale' in ((c as unknown[])[1] as object))

// Al pasar el puntero, solo la cara cerrada se agranda apenas: abierto, el zoom se ve raro.
describe('NotchPill: zoom al pasar el puntero', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it('cerrado, la cara crece apenas', async () => {
    to.mockClear()
    const w = mount(NotchPill, { props: { modo: 'cerrado', foco: false, circular: true } })
    await w.get('.face').trigger('mouseenter')
    expect(escalasDeLaCara(w.get('.face').element)).toHaveLength(1)
    w.unmount()
  })

  it('abierto, no hay zoom', async () => {
    to.mockClear()
    const w = mount(NotchPill, { props: { modo: 'panel', foco: false } })
    await w.get('.face').trigger('mouseenter')
    await w.get('.face').trigger('mouseleave')
    expect(escalasDeLaCara(w.get('.face').element)).toHaveLength(0)
    w.unmount()
  })
})
