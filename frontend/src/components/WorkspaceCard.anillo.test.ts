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
vi.mock('./AvatarAnillo.vue', () => ({
  default: {
    props: ['id', 'estado', 'urgente', 'size'],
    render(this: { id: string; estado: string; size: number }) {
      return h('span', { class: 'anillo-mock', 'data-id': this.id, 'data-estado': this.estado, 'data-size': this.size })
    },
  },
}))
vi.mock('./StatusPill.vue', () => ({
  default: {
    props: ['status', 'label'],
    render(this: { status: string; label?: string }) {
      return h('span', { class: 'pill-mock', 'data-status': this.status, 'data-label': this.label ?? '' })
    },
  },
}))

const { default: WorkspaceCard } = await import('./WorkspaceCard.vue')

const ag = (extra: Partial<Agent>): Agent => ({
  pane_id: 'p1', kind: 'claude', status: 'idle', session_id: 's1', title: 't', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const ws = (agents: Agent[]): Workspace => ({
  id: 'w1', number: 1, label: 'Uno', pinned: false, status: 'idle', tabs: [{ id: 'w1:t1', label: '1', agents }],
})
const montar = (agents: Agent[]) => mount(WorkspaceCard, { props: { ws: ws(agents), now: Date.now() } })

describe('WorkspaceCard: avatar-anillo de 12 px', () => {
  it('con una sola sesión va en la cabecera, con su pane y su estado', () => {
    const w = montar([ag({ pane_id: 'terminal_5', status: 'working' })])
    const a = w.get('.ws-head .anillo-mock')
    expect(a.attributes()).toMatchObject({ 'data-id': 'terminal_5', 'data-estado': 'trabajando', 'data-size': '12' })
  })

  it('con varias sesiones no: cada fila lleva el suyo', () => {
    const w = montar([ag({ pane_id: 'a' }), ag({ pane_id: 'b', session_id: 's2' })])
    expect(w.find('.ws-head .anillo-mock').exists()).toBe(false)
  })
})
