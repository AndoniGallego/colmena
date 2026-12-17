import { describe, expect, it } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import { estadoDeGrupo } from './estadoVisual'
import { estadosDelEspacio, sortWorkspaces, wsFlags, wsNeedsUser } from './order'

const ag = (pane: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: 'idle',
  session_id: `s-${pane}`,
  title: pane,
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  ...extra,
})

const espacio = (id: string, number: number, agents: Agent[], ayudantes?: Agent[]): Workspace => ({
  id,
  number,
  label: id,
  pinned: false,
  status: 'idle',
  tabs: [{ id: `${id}:t1`, label: '1', agents }],
  ...(ayudantes ? { ayudantes } : {}),
})

describe('estado en cascada de las abejas', () => {
  const reina = espacio('w1', 2, [ag('m')], [ag('h', { asks_user: true })])
  const quieto = espacio('w2', 1, [ag('q')])

  it('una abeja que pregunta hace que la colmena te necesite', () => {
    expect(wsFlags(reina).asks).toBe(true)
    expect(wsNeedsUser(reina)).toBe(true)
    expect(estadoDeGrupo(estadosDelEspacio(reina))).toBe('necesita')
  })

  it('sortWorkspaces la pone antes que una quieta', () => {
    expect(sortWorkspaces([quieto, reina], new Map()).map((w) => w.id)).toEqual(['w1', 'w2'])
  })
})
