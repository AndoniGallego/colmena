// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const openTerminal = vi.fn()
const descartar = vi.fn()
vi.mock('../state/terminales', () => ({ openTerminal: (p: string) => openTerminal(p), closeTerminal: vi.fn(), openTerminalId: { value: null } }))
const openSessionChat = vi.fn()
vi.mock('../state/session', () => ({ openSessionChat: (s: string) => openSessionChat(s) }))
const { default: PedidosPestanaChat } = await import('./PedidosPestanaChat.vue')
const { boardState } = await import('../state/app')
vi.mock('../state/pedidosPestana', async (orig) => {
  const m = await orig<typeof import('../state/pedidosPestana')>()
  return { ...m, descartarResuelto: (id: string) => descartar(id) }
})
const { pedidosPestana } = await import('../state/pedidosPestana')

describe('PedidosPestanaChat resueltos', () => {
  it('muestra «Lanzada ✓» con botón a la sesión y «Rechazada» sin botón', async () => {
    const ahora = Math.floor(Date.now() / 1000)
    pedidosPestana.resueltos = [
      { id: 'a', accion: 'tarea', estado: 'lanzada', titulo: 'Tarea X', origen: { session_id: 's1', pane_id: 'w1:p1' }, pane_id: 'w9:p2', ts: ahora - 30 },
      { id: 'b', accion: 'tarea', estado: 'rechazada', titulo: 'Otra', origen: { session_id: 's1', pane_id: 'w1:p1' }, ts: ahora - 5 },
      { id: 'c', accion: 'tarea', estado: 'lanzada', titulo: 'Sin pegar', origen: { session_id: 's1', pane_id: 'w1:p1' }, pane_id: 'w9:p3', sin_pegar: true, ts: ahora - 3 },
    ]
    const w = mount(PedidosPestanaChat, { props: { sessionId: 's1' } })
    const filas = w.findAll('.resuelto')
    expect(filas[0].text()).toContain('Lanzada')
    expect(filas[0].find('svg.res-check').exists()).toBe(true)
    expect(filas[1].text()).toContain('Rechazada')
    expect(filas[1].find('button.res-ir').exists()).toBe(false)
    await filas[0].find('button.res-ir').trigger('click')
    expect(openTerminal).toHaveBeenCalledWith('w9:p2')
    expect(filas[2].text()).not.toContain('Lanzada')
    expect(filas[2].find('svg.res-check').exists()).toBe(false)
    expect(filas[2].text()).toContain('no pude pegar')
  })

  it('muestra solo los de las últimas 24 h, el más viejo arriba, y la x los descarta', async () => {
    const ahora = Math.floor(Date.now() / 1000)
    const base = { accion: 'tarea', estado: 'lanzada', origen: { session_id: 's1', pane_id: 'w1:p1' } }
    pedidosPestana.resueltos = [
      { ...base, id: 'nuevo', titulo: 'Nuevo', ts: ahora - 10 },
      { ...base, id: 'medio', titulo: 'Medio', ts: ahora - 3600 },
      { ...base, id: 'viejo', titulo: 'Viejo', ts: ahora - 90_000 },
    ] as never
    const w = mount(PedidosPestanaChat, { props: { sessionId: 's1' } })
    const filas = w.findAll('.resuelto')
    expect(filas.map((f) => f.find('.res-nombre').text())).toEqual(['Medio', 'Nuevo'])
    const x = filas[0].find('button.res-quitar')
    expect(x.attributes('aria-label')).toBeTruthy()
    descartar.mockClear()
    await x.trigger('click')
    expect(descartar).toHaveBeenCalledWith('medio')
  })

  it('«Ir a la sesión» abre la conversación si en ese pane hay una sesión de Claude', async () => {
    const ahora = Math.floor(Date.now() / 1000)
    boardState.value = { ...boardState.value, board: { workspaces: [{ workspace_id: 'w9', label: 'B', tabs: [{ tab_id: 't', label: 't', agents: [{ pane_id: 'w9:p7', session_id: 'sid-hija' }], terminales: [] }] }] } as never }
    pedidosPestana.resueltos = [
      { id: 'z', accion: 'tarea', estado: 'lanzada', titulo: 'Hija', origen: { session_id: 's1', pane_id: 'w1:p1' }, pane_id: 'w9:p7', ts: ahora - 5 },
    ] as never
    openTerminal.mockClear()
    const w = mount(PedidosPestanaChat, { props: { sessionId: 's1' } })
    await w.find('button.res-ir').trigger('click')
    expect(openSessionChat).toHaveBeenCalledWith('sid-hija')
    expect(openTerminal).not.toHaveBeenCalled()
  })
})

describe('PedidosPestanaChat resueltos · se van solas', () => {
  it('la «Lanzada ✓» desaparece sin recargar cuando su sesión se cierra', async () => {
    const ahora = Math.floor(Date.now() / 1000)
    const conHija = { workspaces: [{ id: 'w9', label: 'B', tabs: [{ id: 't', label: 't', agents: [{ pane_id: 'w9:p7', session_id: 'sid-hija' }], terminales: [] }] }] }
    boardState.value = { ...boardState.value, board: conHija as never }
    pedidosPestana.resueltos = [
      { id: 'v', accion: 'tarea', estado: 'lanzada', titulo: 'Hija', origen: { session_id: 's1', pane_id: 'w1:p1' }, pane_id: 'w9:p7', ts: ahora - 600 },
      { id: 'r', accion: 'tarea', estado: 'rechazada', titulo: 'No', origen: { session_id: 's1', pane_id: 'w1:p1' }, ts: ahora - 2 },
    ] as never
    const w = mount(PedidosPestanaChat, { props: { sessionId: 's1' } })
    expect(w.findAll('.resuelto .res-nombre').map((f) => f.text())).toEqual(['Hija', 'No'])
    boardState.value = { ...boardState.value, board: { workspaces: [{ ...conHija.workspaces[0], tabs: [] }] } as never }
    await w.vm.$nextTick()
    expect(w.findAll('.resuelto .res-nombre').map((f) => f.text())).toEqual(['No'])
  })

  it('la «Rechazada» se va sola a los pocos segundos, sin recargar', async () => {
    vi.useFakeTimers()
    try {
      const ahora = Math.floor(Date.now() / 1000)
      pedidosPestana.resueltos = [
        { id: 'r2', accion: 'tarea', estado: 'rechazada', titulo: 'Fuera', origen: { session_id: 's1', pane_id: 'w1:p1' }, ts: ahora },
      ] as never
      const w = mount(PedidosPestanaChat, { props: { sessionId: 's1' } })
      expect(w.findAll('.resuelto')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(9000)
      expect(w.findAll('.resuelto')).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
