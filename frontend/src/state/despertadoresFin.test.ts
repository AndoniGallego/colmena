import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { Mr } from '../api/mrsApi'

const boardState = ref<{ board: unknown }>({ board: null })
vi.mock('./app', () => ({ boardState }))

const { opcionesFin } = await import('./despertadoresFin')

const agente = (pane_id: string, p: Record<string, unknown> = {}) => ({ pane_id, session_id: `s-${pane_id}`, title: '', kind: 'claude', ...p })

function tablero() {
  boardState.value = {
    board: {
      workspaces: [
        { tabs: [{ label: 'API', agents: [agente('w1:p1', { title: 'Backend' }), agente('w1:p2')] }] },
        { tabs: [{ label: 'Shell', agents: [agente('w2:p1', { kind: 'shell' }), agente('w2:p2', { session_id: '' })] }] },
      ],
    },
  }
}

const mr = (iid: number, rol: 'autor' | 'revisor') => ({ ref: `7:${iid}`, iid, titulo: `MR ${iid}`, rol }) as Mr

describe('opcionesFin', () => {
  it('sin tablero no ofrece sesiones', () => {
    boardState.value = { board: null }
    expect(opcionesFin('w1:p1')).toEqual({ sesiones: [], mrs: [] })
  })

  it('ofrece las otras sesiones de Claude, sin la propia, ni terminales, ni las que no tienen sesión', () => {
    tablero()
    expect(opcionesFin('w1:p1').sesiones).toEqual([{ id: 'w1:p2', nombre: 'API' }])
    expect(opcionesFin('w9:p9').sesiones.map((s) => s.nombre)).toEqual(['Backend', 'API'])
  })

  it('ofrece solo los MRs propios, con el iid y el título', () => {
    tablero()
    expect(opcionesFin('w1:p1', [mr(12, 'autor'), mr(13, 'revisor')]).mrs).toEqual([{ id: '7:12', nombre: '!12 MR 12' }])
  })
})
