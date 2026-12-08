import { describe, expect, it } from 'vitest'
import type { Board } from '../api/types'
import { sesionDePane } from './terminales'

const board = {
  workspaces: [{ workspace_id: 'w1', label: 'A', tabs: [
    { tab_id: 't1', label: 'x', agents: [{ pane_id: 'w1:p2', session_id: 'sid-hija' }, { pane_id: 'w1:p3', session_id: null }], terminales: [{ pane_id: 'w1:p9' }] },
  ] }],
} as unknown as Board

describe('sesionDePane', () => {
  it('da la sesión de Claude que vive en ese pane', () => {
    expect(sesionDePane(board, 'w1:p2')).toBe('sid-hija')
  })
  it('null para una terminal común, un agente sin sesión o sin tablero', () => {
    expect(sesionDePane(board, 'w1:p9')).toBeNull()
    expect(sesionDePane(board, 'w1:p3')).toBeNull()
    expect(sesionDePane(null, 'w1:p2')).toBeNull()
    expect(sesionDePane(board, null)).toBeNull()
  })
})
