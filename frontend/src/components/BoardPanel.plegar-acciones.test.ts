// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Board, Workspace } from '../api/types'

vi.mock('../motion', () => ({
  gsap: { killTweensOf: () => {}, from: () => {}, fromTo: () => {}, to: () => {}, set: () => {}, timeline: () => ({ fromTo: () => ({}), to: () => ({}) }) },
  Flip: { getState: () => null, from: () => ({ progress: () => ({ kill: () => {} }) }) },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
  vSpotlight: () => {},
  haptic: () => {},
}))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/time', () => ({ useNow: () => ref(Date.now()), ago: () => 'hace 1 min' }))
vi.mock('../state/mudanza', () => ({ iniciarMudanza: vi.fn() }))
const ord = ref<string[]>([])
const hl = ref<{ paneId: string; n: number } | null>(null)
vi.mock('../state/ordenTablero', () => ({
  ordenGuardado: ord,
  ordenError: ref(''),
  plegadasError: ref(''),
  plegadasGuardado: ref([]),
  hayOrdenManual: ref(false),
  guardarOrden: vi.fn(async (ids: string[]) => { ord.value = ids }),
  guardarPlegadas: vi.fn(),
  volverOrdenAutomatico: vi.fn(),
}))
const boardRef = ref<Board | null>(null)
vi.mock('../state/app', () => ({
  boardState: { get value() { return { board: boardRef.value, connection: 'live', transitions: {} } } },
  highlight: hl,
}))
const emisores: Record<string, (ev: string, ...a: unknown[]) => void> = {}
vi.mock('./WorkspaceCard.vue', () => ({
  default: {
    props: ['ws', 'now', 'reorder'],
    emits: ['reorder-move', 'reorder-key', 'grip-down', 'grip-cancel-hold', 'toggle-plegada'],
    render(this: { ws: Workspace; $emit: (ev: string, ...a: unknown[]) => void }) {
      emisores[this.ws.id] = (ev, ...a) => this.$emit(ev, ...a)
      return h('div', { class: 'ws', 'data-ws-id': this.ws.id })
    },
  },
}))
for (const n of ['LimpiezaChip', 'MudanzaChip', 'MudanzaSheet', 'NuevaTerminalSheet', 'RetomarSesionSheet', 'Icon', 'EmptyState'])
  vi.doMock(`./${n}.vue`, () => ({ default: { render: () => null } }))
vi.mock('./ViewFrame.vue', () => ({
  default: { props: ['title'], render(this: { $slots: { default?: () => unknown } }) { return this.$slots.default?.() } },
}))

const { default: BoardPanel } = await import('./BoardPanel.vue')

const mk = (i: number, working = false): Workspace => ({
  id: `s${i}`, number: i, label: `s${i}`, pinned: false, status: working ? 'working' : 'idle',
  tabs: [{ id: `s${i}:t1`, label: '1', agents: working ? [{ pane_id: `s${i}:p1`, kind: 'claude', status: 'working', session_id: 's', title: 't', doing: '', pending: '', asks_user: false, last_activity: null }] : [] }],
})
const montar = async (ws: Workspace[]) => {
  boardRef.value = { updated_at: new Date().toISOString(), focused_tab_id: null, self_pane_id: null, workspaces: ws, terminales: 'ok', conflictos: [], caidos: [] }
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(BoardPanel) })
  app.mount(el)
  apps.push(app)
  await nextTick()
  return el
}
const apps: { unmount: () => void }[] = []
const hay = (el: HTMLElement, id: string) => !!el.querySelector(`[data-ws-id="${id}"]`)

Element.prototype.scrollIntoView = vi.fn()

afterEach(() => {
  for (const a of apps.splice(0)) a.unmount()
  ord.value = []
  hl.value = null
  document.body.innerHTML = ''
})

describe('BoardPanel: plegado y acciones', () => {
  it('ir a una sesión que está plegada despliega la lista y muestra su tarjeta', async () => {
    const ws = Array.from({ length: 40 }, (_, i) => mk(i, i === 35))
    const el = await montar(ws)
    expect(hay(el, 's35')).toBe(false)
    hl.value = { paneId: 's35:p1', n: 1 }
    await nextTick()
    await nextTick()
    expect(hay(el, 's35')).toBe(true)
  })

  it('mover con teclado la última tarjeta visible no la hace desaparecer', async () => {
    const el = await montar(Array.from({ length: 40 }, (_, i) => mk(i)))
    expect(hay(el, 's29')).toBe(true)
    expect(hay(el, 's30')).toBe(false)
    emisores['s29']!('reorder-move', 1)
    await nextTick()
    await nextTick()
    expect(hay(el, 's29')).toBe(true)
    expect(el.querySelector('.ver-mas')).toBeNull()
  })
})
