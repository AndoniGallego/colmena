import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttpApi } from './http'

const respuesta = (body: unknown) => ({
  ok: true,
  status: 200,
  statusText: '',
  headers: new Headers(),
  clone() {
    return this
  },
  async json() {
    return body
  },
})

const agente = (extra: Record<string, unknown>) => ({ pane_id: 'g1:p1', kind: 'claude', status: 'idle', ...extra })

describe('modo de permisos del agente', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('conserva el modo string y descarta los que no lo son', async () => {
    const board = {
      workspaces: [{ id: 'w1', tabs: [{ id: 't1', agents: [agente({ modo: 'plan' }), agente({ modo: 3 }), agente({})] }] }],
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta(board)))
    const b = await createHttpApi(vi.fn()).getBoard()
    const [a, c, d] = b.workspaces[0].tabs[0].agents
    expect(a.modo).toBe('plan')
    expect('modo' in c).toBe(false)
    expect('modo' in d).toBe(false)
  })
})
