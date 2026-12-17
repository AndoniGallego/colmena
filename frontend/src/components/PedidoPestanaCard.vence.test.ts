// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PedidoPestana } from '../api/types'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
const reloj = ref(0)
vi.mock('../lib/time', async (orig) => ({ ...(await orig<typeof import('../lib/time')>()), useNow: () => reloj }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

const { default: PedidoPestanaCard } = await import('./PedidoPestanaCard.vue')

const VENCE = 1_800_000_900
const pedido: PedidoPestana = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  carpeta: '/home/usuario/proyecto',
  mensaje: 'Arrancá',
  origen: { pane_id: 'w1:p1', nombre: 'Tienda', session_id: '' },
  ts: VENCE - 900,
  vence: VENCE,
}
const en = (s: number) => {
  reloj.value = (VENCE - s) * 1000
  vi.setSystemTime(reloj.value)
}
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

describe('PedidoPestanaCard vence', () => {
  it('en los últimos 2 minutos se marca urgente; antes no', async () => {
    en(600)
    const w = mount(PedidoPestanaCard, { props: { pedido } })
    expect(w.find('.vence').classes()).not.toContain('urgente')
    en(110)
    await nextTick()
    expect(w.find('.vence').classes()).toContain('urgente')
    expect(w.find('.vence').text()).toBe('vence en 2 min')
  })

  it('mientras la tarjeta tiene foco el texto queda quieto; al salir se pone al día', async () => {
    en(605)
    const w = mount(PedidoPestanaCard, { props: { pedido }, attachTo: document.body })
    await w.find('button.ghost').trigger('focusin')
    en(585)
    await nextTick()
    expect(w.find('.vence').text()).toBe('vence en 11 min')
    await w.find('button.ghost').trigger('focusout')
    expect(w.find('.vence').text()).toBe('vence en 10 min')
    w.unmount()
  })

  it('el texto quieto se suelta a los 30 s aunque siga el foco', async () => {
    en(600)
    const w = mount(PedidoPestanaCard, { props: { pedido }, attachTo: document.body })
    await w.find('button.ghost').trigger('focusin')
    en(560)
    await nextTick()
    expect(w.find('.vence').text()).toBe('vence en 10 min')
    en(540)
    await nextTick()
    expect(w.find('.vence').text()).toBe('vence en 9 min')
    w.unmount()
  })

  it('el congelado cuenta desde el instante real del foco, no desde el último tic de 30 s', async () => {
    en(605)
    const w = mount(PedidoPestanaCard, { props: { pedido }, attachTo: document.body })
    vi.setSystemTime(reloj.value + 29_000)
    await w.find('button.ghost').trigger('focusin')
    reloj.value += 30_000
    vi.setSystemTime(reloj.value + 29_000)
    await nextTick()
    expect(w.find('.vence').text()).toBe('vence en 11 min')
    w.unmount()
  })

  it('el ámbar sigue vivo con foco y el texto se suelta al entrar en los últimos 2 minutos', async () => {
    en(600)
    const w = mount(PedidoPestanaCard, { props: { pedido }, attachTo: document.body })
    await w.find('button.ghost').trigger('focusin')
    en(110)
    await nextTick()
    expect(w.find('.vence').classes()).toContain('urgente')
    expect(w.find('.vence').text()).toBe('vence en 2 min')
    w.unmount()
  })

  it('al vencer con foco muestra que venció', async () => {
    en(600)
    const w = mount(PedidoPestanaCard, { props: { pedido }, attachTo: document.body })
    await w.find('button.ghost').trigger('focusin')
    en(-1)
    await nextTick()
    expect(w.find('.vence').text()).not.toBe('vence en 10 min')
    expect(w.find('.vence').classes()).not.toContain('urgente')
    w.unmount()
  })
})
