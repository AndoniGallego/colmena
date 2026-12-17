// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../motion', () => ({
  gsap: { set() {}, killTweensOf() {}, to: () => ({}), fromTo: () => ({}) },
  isSoft: () => false,
}))
vi.mock('../../state/notch', () => ({
  puente: () => ({ enPrograma: false, tamano() {}, forma() {}, arrastrar() {} }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({ duracionEnCurso: () => null, ATRIBUTO_SALIENDO: 'data-saliendo' }))

import NotchPill from './NotchPill.vue'

// Al cerrar hacia el círculo, la cara ya tiene la forma redonda mientras la pastilla se achica: así el morph termina
// en el círculo y no en un óvalo que después salta.
describe('NotchPill cierre redondo', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it('durante el cierre la cara ya es redonda, aunque el tamaño lo siga manejando la animación', async () => {
    const w = mount(NotchPill, { props: { modo: 'panel', foco: false, circular: false } })
    await w.setProps({ modo: 'cerrado', circular: true })
    await nextTick()
    const clases = w.get('.pill').classes()
    expect(clases).toContain('redonda')
    expect(clases).not.toContain('circular')
    w.unmount()
  })
})
