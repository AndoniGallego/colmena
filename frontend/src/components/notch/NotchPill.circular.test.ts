// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../motion', () => ({
  gsap: { set() {}, killTweensOf() {}, to: () => ({}), fromTo: () => ({}) },
  isSoft: () => true,
}))
vi.mock('../../state/notch', () => ({
  puente: () => ({ enPrograma: false, tamano() {}, forma() {}, arrastrar() {} }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({ duracionEnCurso: () => null, ATRIBUTO_SALIENDO: 'data-saliendo' }))

import NotchPill from './NotchPill.vue'

// Cerrado y en orden, la pastilla es un círculo que abraza la colmena; abierta es la de siempre.
describe('NotchPill circular', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it('con circular la pastilla lleva la clase que la vuelve redonda', () => {
    const w = mount(NotchPill, { props: { modo: 'cerrado', foco: false, circular: true } })
    expect(w.get('.pill').classes()).toContain('circular')
    w.unmount()
  })

  it('sin circular (abierta o con texto) no', () => {
    const w = mount(NotchPill, { props: { modo: 'panel', foco: false, circular: false } })
    expect(w.get('.pill').classes()).not.toContain('circular')
    w.unmount()
  })

  it('la cara lleva la etiqueta que le pasan (el resumen), o "Colmena" a secas', () => {
    const w = mount(NotchPill, { props: { modo: 'cerrado', foco: false, circular: true, etiqueta: 'Colmena: 1 te toca, 3 trabajando' } })
    expect(w.get('.face').attributes('aria-label')).toBe('Colmena: 1 te toca, 3 trabajando')
    w.unmount()
    const sin = mount(NotchPill, { props: { modo: 'cerrado', foco: false } })
    expect(sin.get('.face').attributes('aria-label')).toBe('Colmena')
    sin.unmount()
  })
})
