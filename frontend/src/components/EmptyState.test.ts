// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import EmptyState from './EmptyState.vue'

describe('EmptyState', () => {
  it('con celda muestra la celda vacía grande en lugar del ícono', () => {
    const w = mount(EmptyState, { props: { celda: true, icon: 'chat' }, global: { stubs: { Icon: true } } })
    expect(w.find('.celda-vacia').exists()).toBe(true)
    expect(w.find('icon-stub').exists()).toBe(false)
  })

  it('sin celda no la dibuja', () => {
    const w = mount(EmptyState, { props: { title: 'Nada' } })
    expect(w.find('.celda-vacia').exists()).toBe(false)
  })
})
