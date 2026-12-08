// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Board, Workspace } from '../api/types'
import type { NodoHija } from '../lib/arbolHijas'

vi.mock('../motion', () => ({
  gsap: { from: () => {}, fromTo: () => {}, to: () => {}, set: () => {}, killTweensOf: () => {}, timeline: () => ({ fromTo: () => ({}), to: () => ({}) }) },
  Flip: { getState: () => null, from: () => ({ progress: () => ({ kill: () => {} }) }) },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
  vSpotlight: () => {},
  haptic: () => {},
}))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/time', () => ({ useNow: () => ref(Date.now()), ago: () => 'hace 1 min' }))
vi.mock('../state/mudanza', () => ({ iniciarMudanza: vi.fn() }))
vi.mock('../state/ordenTablero', async () => {
  const { ref } = await import('vue')
  return {
    ordenGuardado: ref<string[]>([]),
    ordenError: ref(''),
    plegadasError: ref(''),
    plegadasGuardado: ref<string[]>([]),
    desplegadasGuardado: ref<string[]>([]),
    alternarDesplegada: vi.fn(),
    desplegarClaves: vi.fn(),
    hayOrdenManual: ref(false),
    guardarOrden: vi.fn(),
    guardarPlegadas: vi.fn(),
    volverOrdenAutomatico: vi.fn(),
  }
})
const boardRef = ref<Board | null>(null)
const hl = ref<{ paneId: string; n: number } | null>(null)
vi.mock('../state/app', () => ({
  boardState: { get value() { return { board: boardRef.value, connection: 'live', transitions: {} } } },
  highlight: hl,
}))
const emitir: Record<string, (ev: string, ...a: unknown[]) => void> = {}
vi.mock('./WorkspaceCard.vue', () => ({
  default: {
    props: ['ws', 'now', 'reorder', 'hijasDe', 'vivas'],
    emits: ['reorder-move', 'reorder-key', 'grip-down', 'grip-cancel-hold', 'toggle-plegada'],
    render(this: { ws: Workspace; hijasDe?: ReadonlyMap<string, NodoHija[]>; $emit: (ev: string, ...a: unknown[]) => void }) {
      emitir[this.ws.id] = this.$emit
      const planas = (ns: NodoHija[]): NodoHija[] => ns.flatMap((n) => [n, ...planas(n.hijas)])
      const panes = this.ws.tabs.flatMap((t) => t.agents.map((a) => a.pane_id))
      const hijas = panes.flatMap((p) => planas(this.hijasDe?.get(p) ?? []))
      return h('div', { class: 'ws', 'data-ws-id': this.ws.id }, hijas.map((n) => h('div', { 'data-pane': n.agent.pane_id })))
    },
  },
}))
for (const n of ['LimpiezaChip', 'MudanzaChip', 'MudanzaSheet', 'NuevaTerminalSheet', 'RetomarSesionSheet', 'Icon', 'EmptyState'])
  vi.doMock(`./${n}.vue`, () => ({ default: { render: () => null } }))
vi.mock('./ViewFrame.vue', () => ({
  default: { props: ['title'], render(this: { $slots: { default?: () => unknown } }) { return this.$slots.default?.() } },
}))

const { default: BoardPanel } = await import('./BoardPanel.vue')
const { alternarDesplegada, desplegarClaves, desplegadasGuardado, guardarOrden, guardarPlegadas, ordenGuardado, plegadasGuardado } = await import('../state/ordenTablero')

const ag = (pane: string, session: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane, kind: 'claude', status: 'idle', session_id: session, title: pane, doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const ws = (id: string, number: number, agents: Agent[]): Workspace => ({
  id, number, label: id, pinned: false, status: 'idle', tabs: [{ id: `${id}:t1`, label: '1', agents }],
})
const tablero = (workspaces: Workspace[]): Board => ({
  updated_at: new Date().toISOString(), focused_tab_id: null, self_pane_id: null, workspaces, terminales: 'ok', conflictos: [], caidos: [],
})
let desmontar = () => {}
const montar = async () => {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(BoardPanel) })
  app.mount(el)
  desmontar = () => app.unmount()
  await nextTick()
  return el
}

beforeEach(() => {
  vi.mocked(guardarOrden).mockClear()
  vi.mocked(alternarDesplegada).mockClear()
  vi.mocked(desplegarClaves).mockClear()
  vi.mocked(guardarPlegadas).mockClear()
  plegadasGuardado.value = []
  ordenGuardado.value = []
  desplegadasGuardado.value = []
  hl.value = null
})

afterEach(() => desmontar())

describe('BoardPanel con ayudantes', () => {
  it('al mover quietas, la madre activa solo por una hija queda fija como activa', async () => {
    ordenGuardado.value = ['q1', 'm', 'q2']
    boardRef.value = tablero([
      ws('m', 1, [ag('m:p1', 's-m')]),
      ws('h', 2, [ag('h:p1', 's-h', { status: 'working', origen: { session_id: 's-m' } })]),
      ws('q1', 3, [ag('q1:p1', 's-q1')]),
      ws('q2', 4, [ag('q2:p1', 's-q2')]),
    ])
    const el = await montar()
    expect([...el.querySelectorAll('[data-ws-id]')].map((e) => (e as HTMLElement).dataset.wsId)).toEqual(['m', 'q1', 'q2'])
    emitir['q2']!('reorder-move', -1)
    expect(guardarOrden).toHaveBeenCalledWith(['q2', 'm', 'q1'])
  })

  it('destacar una hija nieta despliega sus madres que estaban plegadas y la lleva a la vista', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => (fn(), 0))
    desplegadasGuardado.value = ['s-m']
    boardRef.value = tablero([
      ws('m', 1, [ag('m:p1', 's-m')]),
      ws('h', 2, [ag('h:p1', 's-h1', { origen: { session_id: 's-m' } }), ag('h:p2', 's-h2', { origen: { session_id: 's-h1' } })]),
    ])
    await montar()
    hl.value = { paneId: 'h:p2', n: 1 }
    await nextTick()
    await nextTick()
    expect(alternarDesplegada).not.toHaveBeenCalled()
    expect(desplegarClaves).toHaveBeenCalledTimes(1)
    expect(vi.mocked(desplegarClaves).mock.calls[0]![0]).toEqual(['s-m', 's-h1'])
    expect(guardarPlegadas).not.toHaveBeenCalled()
    expect(scroll).toHaveBeenCalledTimes(1)
    expect((scroll.mock.contexts[0] as HTMLElement).dataset.pane).toBe('h:p2')
    vi.unstubAllGlobals()
  })

  it('destacar una hija cuya madre está en una tarjeta plegada despliega esa tarjeta', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => (fn(), 0))
    plegadasGuardado.value = ['otra', 'm']
    boardRef.value = tablero([
      ws('m', 1, [ag('m:p1', 's-m')]),
      ws('h', 2, [ag('h:p1', 's-h1', { origen: { session_id: 's-m' } })]),
      ws('otra', 3, [ag('otra:p1', 's-o')]),
    ])
    await montar()
    hl.value = { paneId: 'h:p1', n: 1 }
    await nextTick()
    expect(guardarPlegadas).toHaveBeenCalledTimes(1)
    expect(guardarPlegadas).toHaveBeenCalledWith(['otra'])
    vi.unstubAllGlobals()
  })
})
