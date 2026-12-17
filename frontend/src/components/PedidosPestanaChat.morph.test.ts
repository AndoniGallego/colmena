// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { PedidoPermiso, PedidoPestana, PedidoResuelto } from '../api/types'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
const flipFrom = vi.fn()
const anim = (_el: unknown, ...vars: { onComplete?: () => void }[]) => vars[vars.length - 1]?.onComplete?.()
const gsapTo = vi.fn(anim)
vi.mock('../motion', () => ({
  gsap: { to: (...a: Parameters<typeof anim>) => gsapTo(...a), fromTo: anim, set: vi.fn() },
  Flip: { getState: vi.fn(() => ({})), from: (...a: unknown[]) => flipFrom(...a) },
  isSoft: () => false,
  useGsap: () => ({ run: (fn: () => unknown) => fn() }),
}))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))
const abrir = vi.fn()
vi.mock('../state/pedidosPestana', async (orig) => {
  const m = await orig<typeof import('../state/pedidosPestana')>()
  return { ...m, abrirPedidoPestana: (id: string) => abrir(id) }
})

const { pedidosPestana } = await import('../state/pedidosPestana')
const { default: PedidosPestanaChat } = await import('./PedidosPestanaChat.vue')
const { default: PedidoPestanaCard } = await import('./PedidoPestanaCard.vue')
const { default: PedidoCard } = await import('./PedidoCard.vue')

const ahora = Math.floor(Date.now() / 1000)
const ped: PedidoPestana = {
  id: 'a',
  carpeta: '/proyecto',
  mensaje: 'Hola',
  origen: { pane_id: 'w1:p1', nombre: 'Sesión A', session_id: 's1' },
  ts: ahora - 5,
  vence: ahora + 600,
}
const resuelto: PedidoResuelto = { id: 'a', accion: 'tarea', estado: 'lanzada', titulo: 'Tarea X', origen: { session_id: 's1', pane_id: 'w1:p1' }, pane_id: 'w9:p2', ts: ahora } as PedidoResuelto

const montar = () => mount(PedidosPestanaChat, { props: { sessionId: 's1' }, attachTo: document.body, global: { stubs: { 'transition-group': false } } })

describe('el pedido se resuelve en su lugar', () => {
  it('la tarjeta tocada pasa a la fila con un check dibujado y el foco va a la fila', async () => {
    pedidosPestana.items = [ped]
    pedidosPestana.resueltos = []
    const w = montar()
    await w.find('button.primary').trigger('click')
    expect(abrir).toHaveBeenCalledWith('a')
    pedidosPestana.items = []
    await nextTick()
    pedidosPestana.resueltos = [resuelto]
    await nextTick()
    await nextTick()
    const fila = w.find('.resuelto')
    expect(fila.exists()).toBe(true)
    expect(fila.find('svg.res-check').exists()).toBe(true)
    expect(fila.attributes('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(fila.element)
    expect(flipFrom).toHaveBeenCalled()
    expect(w.findAllComponents(PedidoPestanaCard)).toHaveLength(0)
    w.unmount()
  })

  it('el grupo sostiene su alto mientras se transforma (el scroll pegado abajo no salta) y lo suelta al final', async () => {
    pedidosPestana.items = [ped, { ...ped, id: 'b', ts: ahora - 4 }]
    pedidosPestana.resueltos = []
    gsapTo.mockClear()
    const w = montar()
    await w.findAll('button.primary')[0].trigger('click')
    pedidosPestana.items = [{ ...ped, id: 'b', ts: ahora - 4 }]
    await nextTick()
    pedidosPestana.resueltos = [resuelto]
    await nextTick()
    await nextTick()
    const grupo = w.find('.pedidos-chat').element as HTMLElement
    const alto = gsapTo.mock.calls.find(([el, v]) => el === grupo && 'minHeight' in (v as object))
    expect(alto).toBeDefined()
    expect(grupo.style.minHeight).toBe('')
    w.unmount()
  })

  it('una fila que llega sin que se haya tocado nada no se roba el foco', async () => {
    pedidosPestana.items = []
    pedidosPestana.resueltos = []
    const w = montar()
    const otro = document.createElement('button')
    document.body.appendChild(otro)
    otro.focus()
    pedidosPestana.resueltos = [{ ...resuelto, id: 'b' }]
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(otro)
    otro.remove()
    w.unmount()
  })

  it('Ir a la sesión y × son zonas táctiles de 44 px', () => {
    pedidosPestana.items = []
    pedidosPestana.resueltos = [resuelto]
    const w = montar()
    expect(w.find('button.res-ir').classes()).toContain('hit')
    expect(w.find('button.res-quitar').classes()).toContain('hit')
    w.unmount()
  })
})

describe('spinner dentro del botón tocado', () => {
  it('en el pedido de pestaña, solo en el botón que se tocó', async () => {
    const w = mount(PedidoPestanaCard, { props: { pedido: ped } })
    await w.find('button.ghost').trigger('click')
    await w.setProps({ busy: true })
    expect(w.find('button.ghost .spin').exists()).toBe(true)
    expect(w.find('button.primary .spin').exists()).toBe(false)
    expect(w.find('button.ghost').attributes('aria-busy')).toBe('true')
  })

  it('en el permiso, solo en el botón que se tocó', async () => {
    const permiso: PedidoPermiso = { id: 'p1', session_id: 's1', pane_id: 'w1:p1', herramienta: 'Bash', entrada: { command: 'ls' }, estado: 'abierto', regla: null }
    const w = mount(PedidoCard, { props: { pedido: permiso } })
    await w.find('button.primary').trigger('click')
    await w.setProps({ busy: true })
    expect(w.find('button.primary .spin').exists()).toBe(true)
    expect(w.find('button.ghost .spin').exists()).toBe(false)
  })
})
