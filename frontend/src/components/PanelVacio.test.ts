// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../state/atajosEstado', () => ({ etiquetaDe: (id: string) => (id === 'buscador' ? 'Ctrl K' : '?') }))

import PanelVacio from './PanelVacio.vue'

describe('PanelVacio: panel derecho sin sesión elegida', () => {
  it('invita a elegir una sesión', () => {
    expect(mount(PanelVacio).get('.empty-title').text()).toBe('Elegí una sesión')
  })

  it('muestra el atajo del buscador con la combinación configurada', () => {
    const w = mount(PanelVacio)
    const fila = w.findAll('.atajo').find((f) => f.text().includes('Buscar'))
    expect(fila?.find('kbd').text()).toBe('Ctrl K')
  })

  it('recuerda que Esc cierra paneles', () => {
    expect(mount(PanelVacio).text()).toMatch(/Esc/)
  })
})
