import type { Ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Board, Workspace } from '../api/types'

vi.mock('./app', async () => {
  const { ref } = await import('vue')
  return { boardState: ref({ board: null }) }
})
vi.mock('./ordenTablero', async () => {
  const { ref } = await import('vue')
  return { ordenGuardado: ref<string[]>([]) }
})

const { tarjetasVisibles, congelarOrden } = await import('./saltos')
const { marcarRetomado, retomando } = await import('./retomando')
const boardState = (await import('./app')).boardState as unknown as Ref<{ board: Board | null }>
const ordenGuardado = (await import('./ordenTablero')).ordenGuardado as unknown as Ref<string[]>

const ag = (pane: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: 'idle',
  session_id: pane,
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

const ids = () => tarjetasVisibles.value.map((w) => w.id)

afterEach(() => {
  vi.useRealTimers()
})

describe('congelarOrden', () => {
  it('tras aprobar, la tarjeta no salta de lugar hasta que pasa el rato', () => {
    vi.useFakeTimers()
    boardState.value.board = tablero([
      espacio('w1', 1, [ag('a', { status: 'blocked' })]),
      espacio('w2', 2, [ag('b', { last_activity: '2026-12-16T10:00:00Z' })]),
      espacio('w3', 3, [ag('c', { last_activity: '2026-12-16T11:00:00Z' })]),
    ])
    expect(ids()).toEqual(['w1', 'w3', 'w2'])
    congelarOrden(5000)
    // La aprobación saca a w1 de «te necesita»: sin congelar bajaría al fondo.
    boardState.value.board = tablero([
      espacio('w1', 1, [ag('a', { status: 'working', last_activity: '2026-12-16T09:00:00Z' })]),
      espacio('w2', 2, [ag('b', { last_activity: '2026-12-16T10:00:00Z' })]),
      espacio('w3', 3, [ag('c', { last_activity: '2026-12-16T11:00:00Z' })]),
    ])
    expect(ids()).toEqual(['w1', 'w3', 'w2'])
    vi.advanceTimersByTime(5000)
    expect(ids()).toEqual(['w3', 'w2', 'w1'])
  })

  it('aprobar desde el chat (marcarRetomado) también congela el orden', () => {
    boardState.value.board = tablero([
      espacio('w1', 1, [ag('a', { status: 'blocked' })]),
      espacio('w2', 2, [ag('b', { last_activity: '2026-12-16T10:00:00Z' })]),
    ])
    marcarRetomado('a')
    boardState.value.board = tablero([
      espacio('w1', 1, [ag('a', { status: 'working' })]),
      espacio('w2', 2, [ag('b', { last_activity: '2026-12-16T10:00:00Z' })]),
    ])
    expect(ids()).toEqual(['w1', 'w2'])
  })

  it('cuando el tablero muestra que la sesión siguió, deja de estar retomando', async () => {
    boardState.value.board = tablero([espacio('w1', 1, [ag('z', { status: 'blocked' })])])
    marcarRetomado('z')
    boardState.value = { board: tablero([espacio('w1', 1, [ag('z', { status: 'working' })])]) }
    await Promise.resolve()
    expect(retomando('z')).toBe(false)
  })

  it('un orden manual nuevo descongela al toque', async () => {
    boardState.value.board = tablero([espacio('w1', 1, [ag('a')]), espacio('w2', 2, [ag('b')])])
    congelarOrden(60_000)
    ordenGuardado.value = ['w2', 'w1']
    await Promise.resolve()
    expect(ids()).toEqual(['w2', 'w1'])
    ordenGuardado.value = []
  })
})
