// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { h, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Workspace } from '../api/types'

vi.mock('../motion', () => ({ gsap: { set: () => {}, fromTo: () => {} }, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('../state/app', () => ({ boardState: { value: { transitions: {} } }, renombrarTerminal: vi.fn() }))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('../state/session', () => ({ openSessionId: { value: null } }))
vi.mock('../state/ordenTablero', () => ({ ordenPestanasGuardado: ref({}), guardarOrdenPestanas: vi.fn() }))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('./Icon.vue', () => ({ default: { render: () => null } }))
vi.mock('./AgentRow.vue', () => ({ default: { render: () => null } }))
vi.mock('./TabLine.vue', () => ({ default: { render: () => null } }))
vi.mock('./TerminalGroup.vue', () => ({ default: { render: () => null } }))
vi.mock('./StatusPill.vue', () => ({
  default: {
    props: ['status', 'label'],
    render(this: { status: string; label?: string }) {
      return h('span', { class: 'pill-mock', 'data-status': this.status, 'data-label': this.label ?? '' })
    },
  },
}))

const { default: WorkspaceCard } = await import('./WorkspaceCard.vue')
const { marcarRetomado, soltarRetomado } = await import('../state/retomando')

const ag = (extra: Partial<Agent>): Agent => ({
  pane_id: 'p1', kind: 'claude', status: 'idle', session_id: 's1', title: 't', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const ws = (agents: Agent[]): Workspace => ({
  id: 'w1', number: 1, label: 'Uno', pinned: false, status: 'idle', tabs: [{ id: 'w1:t1', label: '1', agents }],
})
const montar = (agents: Agent[]) => mount(WorkspaceCard, { props: { ws: ws(agents), now: Date.now() } })

describe('WorkspaceCard: estado de la cabecera', () => {
  it('con una pregunta muestra "Te necesita", el mismo estado de la fila', () => {
    const w = montar([ag({ asks_user: true })])
    const pills = w.findAll('.pill-mock')
    expect(pills).toHaveLength(1)
    expect(pills[0]!.attributes('data-status')).toBe('necesita')
    expect(pills[0]!.attributes('data-label')).toBe('')
  })

  it('bloqueado también es «Te necesita»; Te necesita gana a Trabajando y a Terminó', () => {
    expect(montar([ag({ status: 'blocked', asks_user: true })]).get('.pill-mock').attributes('data-status')).toBe('necesita')
    const w = montar([ag({ status: 'working' }), ag({ pane_id: 'p2', session_id: 's2', termino: true, estado: { hizo: 'x' } }), ag({ pane_id: 'p3', session_id: 's3', status: 'blocked' })])
    expect(w.get('.pill-mock').attributes('data-status')).toBe('necesita')
  })

  it('trabajando gana a Terminó; Terminó solo con estado limpio sin mirar; quieta no muestra nada', () => {
    expect(montar([ag({ status: 'working' }), ag({ pane_id: 'p2', session_id: 's2', termino: true, estado: { hizo: 'x' } })]).get('.pill-mock').attributes('data-status')).toBe('trabajando')
    const t = montar([ag({ termino: true, estado: { hizo: 'x' } })])
    expect(t.find('.pill-mock').exists()).toBe(false)
    expect(t.get('.ws-termino').text()).toBe('1 terminó')
    expect(montar([ag({ status: 'done' })]).find('.pill-mock').exists()).toBe(false)
  })

  it('recién aprobada la única que esperaba: la cabecera dice Trabajando, no "Te necesita"', () => {
    marcarRetomado('s1')
    const w = montar([ag({ status: 'blocked' })])
    expect(w.get('.pill-mock').attributes('data-status')).toBe('trabajando')
    expect(w.get('.pill-mock').attributes('data-label')).toBe('')
    soltarRetomado('s1')
  })

  it('si otra sesión de la tarjeta sigue esperando, sigue diciendo Te necesita', () => {
    marcarRetomado('s1')
    const w = montar([ag({ status: 'blocked' }), ag({ pane_id: 'p2', session_id: 's2', status: 'blocked' })])
    expect(w.get('.pill-mock').attributes('data-status')).toBe('necesita')
    soltarRetomado('s1')
  })

  it('no tiene raya lateral de color', () => {
    const w = montar([ag({ status: 'blocked' })])
    expect(w.find('.rail').exists()).toBe(false)
  })
})
