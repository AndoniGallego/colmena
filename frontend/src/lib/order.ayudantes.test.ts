import { describe, expect, it } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import { estadoDeGrupo } from './estadoVisual'
import { sortWorkspaces, wsFlags, wsNeedsUser } from './order'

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

describe('estado en cascada de los ayudantes', () => {
  const madre = espacio('w1', 2, [ag('m')], [ag('h', { asks_user: true })])
  const quieto = espacio('w2', 1, [ag('q')])

  it('una hija que pregunta hace preguntar a la tarjeta de su madre', () => {
    expect(wsFlags(madre).asks).toBe(true)
    expect(wsNeedsUser(madre)).toBe(true)
    expect(estadoDeGrupo(wsFlags(madre))).toBe('pregunta')
  })

  it('sortWorkspaces la pone antes que una quieta', () => {
    expect(sortWorkspaces([quieto, madre], new Map()).map((w) => w.id)).toEqual(['w1', 'w2'])
  })
})
