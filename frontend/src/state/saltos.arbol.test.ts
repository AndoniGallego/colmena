import type { Ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Board, Workspace } from '../api/types'

vi.mock('./app', async () => {
  const { ref } = await import('vue')
  return { boardState: ref({ board: null }) }
})
vi.mock('./ordenTablero', async () => {
  const { ref } = await import('vue')
  return { ordenGuardado: ref<string[]>([]) }
})

const { arbolTablero, tarjetasVisibles } = await import('./saltos')
const boardState = (await import('./app')).boardState as unknown as Ref<{ board: Board | null }>

const ag = (pane: string, session: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: 'idle',
  session_id: session,
  title: pane,
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  ...extra,
})
const espacio = (id: string, number: number, agents: Agent[]): Workspace => ({
  id,
  number,
  label: id,
  pinned: false,
  status: 'idle',
  tabs: [{ id: `${id}:t1`, label: '1', agents }],
})
const tablero = (workspaces: Workspace[]): Board => ({
  updated_at: new Date().toISOString(),
  focused_tab_id: null,
  self_pane_id: null,
  workspaces,
  terminales: 'ok',
  conflictos: [],
  caidos: [],
})

const madre = espacio('w1', 1, [ag('w1:p1', 's-m')])
const hija = espacio('w2', 2, [ag('w2:p1', 's-h', { origen: { session_id: 's-m' } })])

describe('tarjetasVisibles sobre el árbol de hijas', () => {
  it('la tarjeta con solo una hija se cuelga de su madre', () => {
    boardState.value.board = tablero([madre, hija])
    expect(tarjetasVisibles.value.map((w) => w.id)).toEqual(['w1'])
    expect(arbolTablero.value.hijasDe.get('w1:p1')?.map((n) => n.agent.pane_id)).toEqual(['w2:p1'])
  })

  it('si la madre desaparece, la hija vuelve a su tarjeta', () => {
    boardState.value.board = tablero([hija])
    expect(tarjetasVisibles.value.map((w) => w.id)).toEqual(['w2'])
  })
})
