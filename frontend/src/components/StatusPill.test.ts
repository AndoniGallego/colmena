// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./Icon.vue', () => ({
  default: { props: ['name'], render(this: { name: string }) { return h('i', { class: 'icon', 'data-name': this.name }) } },
}))

const { default: StatusPill } = await import('./StatusPill.vue')

describe('StatusPill usa el mapa único de estados', () => {
  it('«Te necesita» lleva el aviso y el tono ámbar; trabada, en rojo', () => {
    const w = mount(StatusPill, { props: { status: 'necesita' } })
    expect(w.text()).toBe('Te necesita')
    expect(w.get('.icon').attributes('data-name')).toBe('warn')
    expect(w.get('.pill').attributes('data-st')).toBe('blocked')
    expect(mount(StatusPill, { props: { status: 'trabada' } }).get('.pill').attributes('data-st')).toBe('danger')
  })

  it('Terminó lleva el tilde', () => {
    const w = mount(StatusPill, { props: { status: 'termino' } })
    expect(w.text()).toBe('Terminó')
    expect(w.get('.icon').attributes('data-name')).toBe('check')
  })

  it('trabajando lleva una celda que late y no icono ni punto', () => {
    const w = mount(StatusPill, { props: { status: 'trabajando' } })
    expect(w.text()).toBe('Trabajando')
    expect(w.find('.icon').exists()).toBe(false)
    expect(w.find('.dot').exists()).toBe(false)
    expect(w.get('.celda').attributes('data-late')).toBe('working')
  })

  it('respeta un texto propio', () => {
    expect(mount(StatusPill, { props: { status: 'trabajando', label: 'Retomando…' } }).text()).toBe('Retomando…')
  })
})
