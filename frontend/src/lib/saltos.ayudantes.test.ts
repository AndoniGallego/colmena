import { describe, expect, it } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import { agentesVisibles, proximaQueEspera, tarjetaDeSesion } from './saltos'

const ag = (session: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: `p-${session}`,
  kind: 'claude',
  status: 'idle',
  session_id: session,
  title: session,
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  ...extra,
})

const madre = ag('s-m')
const hija = ag('s-hija', { asks_user: true, origen: { session_id: 's-m' } })
const ws: Workspace = {
  id: 'w1',
  number: 1,
  label: 'Uno',
  pinned: false,
  status: 'idle',
  tabs: [{ id: 'w1:t1', label: '1', agents: [madre] }],
  ayudantes: [hija],
}
const visibles = [ws]

describe('saltos con ayudantes', () => {
  it('proximaQueEspera llega a la hija que pregunta', () => {
    expect(proximaQueEspera(visibles, null)).toBe('s-hija')
  })

  it('agentesVisibles no la incluye (Alt+N solo el primer nivel)', () => {
    expect(agentesVisibles(ws, {}).map((a) => a.session_id)).toEqual(['s-m'])
  })

  it('tarjetaDeSesion de la hija devuelve la tarjeta de la madre', () => {
    expect(tarjetaDeSesion(visibles, 's-hija')?.id).toBe('w1')
  })
})
