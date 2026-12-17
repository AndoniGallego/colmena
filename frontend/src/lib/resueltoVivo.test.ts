import { describe, expect, it } from 'vitest'
import type { Board, PedidoResuelto } from '../api/types'
import { GRACIA_ARRANQUE_S, RECHAZADA_VISIBLE_S, resueltoSigueVivo } from './pedidosPestana'

const ahora = 1_000_000
const tablero = {
  workspaces: [
    { id: 'w9', tabs: [{ id: 'w9:t1', label: '1', agents: [{ pane_id: 'w9:p2', session_id: 'hija' }], terminales: [{ pane_id: 'w9:pT1' }] }] },
  ],
} as unknown as Board
const lanzada = (extra: Partial<PedidoResuelto>): PedidoResuelto => ({
  id: 'x', accion: 'tarea', titulo: 'T', estado: 'lanzada', origen: { session_id: 's1', pane_id: 'w1:p1' }, ts: ahora - 600, ...extra,
})

describe('resueltoSigueVivo', () => {
  it('una «Lanzada ✓» queda mientras su sesión o terminal sigue en el tablero', () => {
    expect(resueltoSigueVivo(lanzada({ pane_id: 'w9:p2' }), tablero, ahora)).toBe(true)
    expect(resueltoSigueVivo(lanzada({ pane_id: 'w9:pT1' }), tablero, ahora)).toBe(true)
  })

  it('se va sola cuando lo que lanzó ya no está en el tablero', () => {
    expect(resueltoSigueVivo(lanzada({ pane_id: 'w9:p7' }), tablero, ahora)).toBe(false)
  })

  it('no se borra mientras arranca: sin pane todavía, o recién lanzada y aún sin aparecer', () => {
    expect(resueltoSigueVivo(lanzada({ pane_id: undefined }), tablero, ahora)).toBe(true)
    expect(resueltoSigueVivo(lanzada({ pane_id: 'w9:p7', ts: ahora - GRACIA_ARRANQUE_S + 5 }), tablero, ahora)).toBe(true)
  })

  it('sin tablero cargado no decide: queda', () => {
    expect(resueltoSigueVivo(lanzada({ pane_id: 'w9:p7' }), null, ahora)).toBe(true)
  })

  it('una «Rechazada» se ve unos segundos y se va sola, sin depender del tablero', () => {
    expect(resueltoSigueVivo(lanzada({ estado: 'rechazada', pane_id: 'w9:p7', ts: ahora - 2 }), tablero, ahora)).toBe(true)
    expect(resueltoSigueVivo(lanzada({ estado: 'rechazada', pane_id: 'w9:p7', ts: ahora - RECHAZADA_VISIBLE_S - 1 }), tablero, ahora)).toBe(false)
    expect(resueltoSigueVivo(lanzada({ estado: 'rechazada', ts: ahora - RECHAZADA_VISIBLE_S - 1 }), null, ahora)).toBe(false)
  })
})
