// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ fromTo: vi.fn(), soft: false }))
vi.mock('../../motion', () => ({
  gsap: { fromTo: h.fromTo, killTweensOf: vi.fn() },
  isSoft: () => h.soft,
  useGsap: () => ({ run: <T>(fn: () => T) => fn() }),
}))

import NotchReunionChip from './NotchReunionChip.vue'

describe('NotchReunionChip', () => {
  it('sin novedades no muestra el contador', () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 0 } })
    expect(w.find('.cuenta').exists()).toBe(false)
    expect(w.find('button').attributes('aria-label')).toBe('Volver a la reunión')
    expect(w.find('.escucha').exists()).toBe(true)
    expect(w.text()).toContain('Reunión')
  })

  it('con novedades muestra cuántas', () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 3 } })
    expect(w.find('.cuenta').text()).toBe('3')
    expect(w.find('button').attributes('aria-label')).toBe('Volver a la reunión, 3 nuevas')
  })

  it('tocarla pide abrir', async () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 0 } })
    await w.find('button').trigger('click')
    expect(w.emitted('abrir')).toHaveLength(1)
  })

  it('es una puerta: por defecto se ve el dorso (la pastilla) y con cara frente gira al botón Reunión', async () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 0 } })
    expect(w.find('.puerta').classes()).toContain('en-dorso')
    expect(w.find('.frente').text()).toContain('Reunión')
    expect(w.find('.frente .entrada').exists()).toBe(true)
    await w.setProps({ cara: 'frente' })
    expect(w.find('.puerta').classes()).not.toContain('en-dorso')
  })

  it('al tocarla manda el centro de la pastilla, de donde sale la abejita', async () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 0 } })
    const boton = w.find('button').element as HTMLElement
    boton.getBoundingClientRect = () => ({ left: 100, top: 10, width: 80, height: 26 }) as DOMRect
    await w.find('button').trigger('click')
    expect(w.emitted('abrir')![0]).toEqual([[140, 23]])
  })

  it('el contador late una vez cada vez que sube', async () => {
    const w = mount(NotchReunionChip, { props: { nuevas: 1 } })
    h.fromTo.mockClear()
    await w.setProps({ nuevas: 2 })
    expect(h.fromTo).toHaveBeenCalledTimes(1)
    expect(h.fromTo.mock.calls[0]![2]).toMatchObject({ scale: 1.12, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.out' })
    await w.setProps({ nuevas: 2 })
    expect(h.fromTo).toHaveBeenCalledTimes(1)
  })
})
