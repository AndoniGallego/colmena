// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { h, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import type { NodoHija } from '../lib/arbolHijas'

vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('../state/app', () => ({ boardState: { value: { transitions: {} } }, renombrarTerminal: vi.fn(async () => {}) }))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('../state/session', () => ({ openSessionId: { value: null } }))
vi.mock('../state/ordenTablero', () => ({
  ordenPestanasGuardado: ref({}),
  guardarOrdenPestanas: vi.fn(),
  desplegadasGuardado: ref([]),
  alternarDesplegada: vi.fn(),
}))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('./Icon.vue', () => ({ default: { render: () => null } }))
vi.mock('./AgentRow.vue', () => ({
  default: {
    props: ['agent', 'reina'],
    render(this: { agent: Agent; reina?: boolean }) {
      return h('div', { 'data-pane': this.agent.pane_id, 'data-reina': String(!!this.reina) })
    },
  },
}))
vi.mock('./TabLine.vue', () => ({ default: { render: () => null } }))
vi.mock('./TerminalGroup.vue', () => ({ default: { render: () => null } }))
vi.mock('./StatusPill.vue', () => ({ default: { render: () => null } }))
vi.mock('./AbejasLinea.vue', () => ({
  default: {
    props: ['reina', 'nodos', 'clave', 'vivas'],
    render(this: { clave: string; nodos: unknown[]; reina: Agent }) {
      return h('div', { class: 'abejas-stub', 'data-clave': this.clave, 'data-n': this.nodos.length, 'data-reina': this.reina.pane_id })
    },
  },
}))

const { default: WorkspaceCard } = await import('./WorkspaceCard.vue')

const ag = (pane: string, session: string): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: 'idle',
  session_id: session,
  title: pane,
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
})

const ws: Workspace = {
  id: 'w1',
  number: 1,
  label: 'Uno',
  pinned: false,
  status: 'idle',
  tabs: [{ id: 'w1:t1', label: '1', agents: [ag('w1:p1', 's-m'), ag('w1:p2', 's-otra')] }],
}
const hija: NodoHija = { agent: ag('w2:p1', 's-h'), wsLabel: 'Dos', wsNumber: 2, tabId: 'w2:t1', tabLabel: '1', hijas: [] }
const fila = (w: ReturnType<typeof mount>, pane: string) =>
  w.findAll('.pestana-row').find((r) => r.find(`[data-pane="${pane}"]`).exists())!

describe('WorkspaceCard con abejas', () => {
  it('cuelga la línea de abejas dentro de la fila de su reina, con las sesiones que lanzó', () => {
    const w = mount(WorkspaceCard, {
      props: { ws, now: Date.now(), hijasDe: new Map([['w1:p1', [hija]]]), vivas: new Set(['s-m']) },
    })
    const stub = fila(w, 'w1:p1').find('.abejas-stub')
    expect(stub.attributes('data-clave')).toBe('s-m')
    expect(stub.attributes('data-n')).toBe('1')
    expect(fila(w, 'w1:p1').get('[data-pane="w1:p1"]').attributes('data-reina')).toBe('true')
    expect(fila(w, 'w1:p2').get('[data-pane="w1:p2"]').attributes('data-reina')).toBe('false')
  })

  it('una reina con solo abejas de fondo también es reina (sin hijasDe)', () => {
    const conFondo: Workspace = { ...ws, tabs: [{ id: 'w1:t1', label: '1', agents: [{ ...ag('w1:p1', 's-m'), subagentes_trabajando: 2 }] }] }
    const w = mount(WorkspaceCard, { props: { ws: conFondo, now: Date.now() } })
    expect(w.get('[data-pane="w1:p1"]').attributes('data-reina')).toBe('true')
    expect(w.get('.abejas-stub').attributes('data-n')).toBe('0')
  })
})
