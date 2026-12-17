import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Board } from '../api/types'
import { alRetomar, marcarRetomado, retomadoEn, retomando, revisarRetomando, soltarRetomado } from './retomando'

const ag = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'p1',
  kind: 'claude',
  status: 'blocked',
  session_id: 's1',
  title: 't',
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  ...extra,
})
const con = (a: Agent): Board => ({
  updated_at: '',
  focused_tab_id: null,
  self_pane_id: null,
  terminales: 'ok',
  conflictos: [],
  caidos: [],
  workspaces: [{ id: 'w1', number: 1, label: 'W', status: 'idle', tabs: [{ id: 't1', label: '1', agents: [a] }] }],
})

const hook = vi.fn()
alRetomar(hook)

beforeEach(() => {
  vi.useFakeTimers()
  hook.mockClear()
  soltarRetomado('s1')
})
afterEach(() => vi.useRealTimers())

describe('retomando', () => {
  it('al aprobar queda retomando, anota cuándo y avisa al tablero (congela el orden)', () => {
    vi.setSystemTime(Date.parse('2026-12-16T12:00:00Z'))
    marcarRetomado('s1')
    expect(retomando('s1')).toBe(true)
    expect(retomadoEn['s1']).toBe(Date.parse('2026-12-16T12:00:00Z'))
    expect(hook).toHaveBeenCalledTimes(1)
  })

  it('mientras el tablero sigue diciendo bloqueada, sigue retomando', () => {
    marcarRetomado('s1')
    revisarRetomando(con(ag()))
    expect(retomando('s1')).toBe(true)
  })

  it('cuando el tablero muestra que siguió, deja de estar retomando (un permiso nuevo vuelve a decir Bloqueado)', () => {
    marcarRetomado('s1')
    revisarRetomando(con(ag({ status: 'working' })))
    expect(retomando('s1')).toBe(false)
    expect(retomadoEn['s1']).toBeTypeOf('number')
  })

  it('si el tablero nunca cambia, se suelta solo al rato', () => {
    marcarRetomado('s1')
    vi.advanceTimersByTime(30_000)
    expect(retomando('s1')).toBe(false)
  })

  it('si falló la aprobación, se suelta y vuelve a Bloqueado', () => {
    marcarRetomado('s1')
    soltarRetomado('s1')
    expect(retomando('s1')).toBe(false)
  })
})
