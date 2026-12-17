// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const { createMockApi } = await import('./mockApi')

describe('mock · pedidos resueltos', () => {
  it('arranca con ejemplos, aprobar y rechazar generan su resuelto y avisan, y se pueden descartar', async () => {
    const api = createMockApi(() => {})
    const antes = await api.getPedidosResueltos()
    expect(antes.length).toBeGreaterThan(0)
    const aviso = vi.fn()
    api.subscribeBoard({ onBoard() {}, onState() {}, onPedidosResueltos: aviso } as never)
    await api.abrirPedidoPestana('550e8400-e29b-41d4-a716-446655440000')
    const despues = await api.getPedidosResueltos()
    expect(despues.some((r) => r.id === '550e8400-e29b-41d4-a716-446655440000' && r.estado === 'lanzada' && r.pane_id)).toBe(true)
    expect(aviso).toHaveBeenCalled()
    // El resuelto queda en el chat de la sesión que pidió, así el demo muestra la tarjeta transformándose en su fila.
    const pedidos = await api.getPedidosPestana()
    const nuevo = despues.find((r) => r.id === '550e8400-e29b-41d4-a716-446655440000')
    expect(nuevo?.origen.session_id).toBe(pedidos[0].origen.session_id)
    await api.descartarPedidoResuelto(antes[0].id)
    expect((await api.getPedidosResueltos()).some((r) => r.id === antes[0].id)).toBe(false)
  })

  it('las «Lanzada ✓» del demo apuntan a sesiones vivas del tablero, así no se van solas', async () => {
    const { resueltoSigueVivo } = await import('../lib/pedidosPestana')
    const api = createMockApi(() => {})
    await api.abrirPedidoPestana('550e8400-e29b-41d4-a716-446655440000')
    const board = await api.getBoard()
    const lanzadas = (await api.getPedidosResueltos()).filter((r) => r.estado === 'lanzada')
    expect(lanzadas.length).toBeGreaterThan(1)
    const enUnRato = Math.floor(Date.now() / 1000) + 3600
    for (const r of lanzadas) expect(resueltoSigueVivo(r, board, enUnRato), r.pane_id).toBe(true)
  })
})
