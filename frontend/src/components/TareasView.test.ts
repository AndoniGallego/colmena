// @vitest-environment jsdom
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ closeTareas: vi.fn() }))

vi.mock('../state/tareas', () => ({ closeTareas: m.closeTareas }))
vi.mock('../lib/viewport', async () => ({ desktop: (await import('vue')).ref(false) }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon' }) } } }))
vi.mock('./ViewFrame.vue', () => ({ default: { template: '<div><slot name="back" /><slot /></div>' } }))
vi.mock('./TrabajadoresCursor.vue', () => ({ default: { template: '<div class="trab" />' } }))

import TareasView from './TareasView.vue'

describe('TareasView', () => {
  it('muestra los trabajadores de fondo', () => {
    expect(mount(TareasView).find('.trab').exists()).toBe(true)
  })

  it('el botón de volver cierra la vista', async () => {
    const w = mount(TareasView)
    await w.find('button.btn-back').trigger('click')
    expect(m.closeTareas).toHaveBeenCalled()
  })
})
