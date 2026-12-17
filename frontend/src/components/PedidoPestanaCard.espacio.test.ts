// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { PedidoPestana } from '../api/types'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))
const { default: PedidoPestanaCard } = await import('./PedidoPestanaCard.vue')

const pedido: PedidoPestana = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  carpeta: '/home/usuario/proyecto',
  mensaje: 'Arrancá',
  origen: { pane_id: 'w1:p1', nombre: 'Obrera Claude', session_id: '' },
  ts: 1_800_000_000,
  vence: 4_000_000_000,
}

describe('PedidoPestanaCard: quién pide', () => {
  it('el nombre y lo que pide van separados por un espacio', () => {
    const w = mount(PedidoPestanaCard, { props: { pedido } })
    expect(w.find('.sesion').element.textContent).toMatch(/Obrera Claude\s+pide abrir una pestaña/)
  })
})
