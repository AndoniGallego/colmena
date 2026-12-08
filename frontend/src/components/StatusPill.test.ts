// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./Icon.vue', () => ({
  default: { props: ['name'], render(this: { name: string }) { return h('i', { class: 'icon', 'data-name': this.name }) } },
}))

const { default: StatusPill } = await import('./StatusPill.vue')

describe('StatusPill usa el mapa único de estados', () => {
  it('"pregunta" se ve con el icono de pregunta, el tono ámbar y su texto', () => {
    const w = mount(StatusPill, { props: { status: 'pregunta' } })
    expect(w.text()).toBe('Te pregunta')
    expect(w.get('.icon').attributes('data-name')).toBe('ask')
    expect(w.get('.pill').attributes('data-st')).toBe('blocked')
  })

  it('bloqueado lleva el aviso', () => {
    const w = mount(StatusPill, { props: { status: 'blocked' } })
    expect(w.text()).toBe('Bloqueado')
    expect(w.get('.icon').attributes('data-name')).toBe('warn')
  })

  it('trabajando lleva una celda que late y no icono ni punto', () => {
    const w = mount(StatusPill, { props: { status: 'working' } })
    expect(w.text()).toBe('Trabajando')
    expect(w.find('.icon').exists()).toBe(false)
    expect(w.find('.dot').exists()).toBe(false)
    expect(w.get('.celda').attributes('data-late')).toBe('working')
  })

  it('respeta un texto propio', () => {
    expect(mount(StatusPill, { props: { status: 'fondo', label: 'Esperándote' } }).text()).toBe('Esperándote')
  })
})
