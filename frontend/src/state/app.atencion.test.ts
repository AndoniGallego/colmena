import { describe, expect, it, vi } from 'vitest'
import type { Agent, Api, Board, Workspace } from '../api/types'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), addEventListener() {} })
})
import { boot, init } from './app'
import { attentionSince } from '../lib/order'

const ag = (pane: string, session: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane, kind: 'claude', status: 'idle', session_id: session, title: pane, doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const ws = (id: string, number: number, agents: Agent[]): Workspace => ({
  id, number, label: id, pinned: false, status: 'idle', tabs: [{ id: `${id}:t1`, label: '1', agents }],
})

describe('atención con ayudantes', () => {
  it('la madre que necesita al usuario solo por una hija entra en attentionSince', async () => {
    const board: Board = {
      updated_at: new Date().toISOString(), focused_tab_id: null, self_pane_id: null, terminales: 'ok', conflictos: [], caidos: [],
      workspaces: [ws('m', 1, [ag('m:p1', 's-m')]), ws('h', 2, [ag('h:p1', 's-h', { asks_user: true, origen: { session_id: 's-m' } })])],
    }
    init({ getBoard: async () => board, subscribeBoard: () => () => {} } as unknown as Api)
    await boot({ quiet: true })
    expect([...attentionSince.keys()]).toEqual(['m'])
  })
})
