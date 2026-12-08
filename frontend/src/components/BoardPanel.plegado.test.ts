import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Board, Workspace } from '../api/types'

vi.mock('../motion', () => ({
  gsap: { from: () => {}, fromTo: () => {}, to: () => {}, set: () => {}, timeline: () => ({ fromTo: () => ({}), to: () => ({}) }) },
  Flip: { getState: () => null, from: () => ({ progress: () => ({ kill: () => {} }) }) },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
  vSpotlight: () => {},
  haptic: () => {},
}))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/time', () => ({ useNow: () => ref(Date.now()), ago: () => 'hace 1 min' }))
vi.mock('../state/mudanza', () => ({ iniciarMudanza: vi.fn() }))
vi.mock('../state/ordenTablero', () => ({
  ordenGuardado: ref(Array.from({ length: 40 }, (_, i) => `s${i}`)),
  ordenError: ref(''),
  plegadasError: ref(''),
  plegadasGuardado: ref([]),
  hayOrdenManual: ref(true),
  guardarOrden: vi.fn(),
  guardarPlegadas: vi.fn(),
  volverOrdenAutomatico: vi.fn(),
}))

const boardRef = ref<Board | null>(null)
vi.mock('../state/app', () => ({
  boardState: { get value() { return { board: boardRef.value, connection: 'live', transitions: {} } } },
  highlight: { value: null },
}))
vi.mock('./WorkspaceCard.vue', () => ({
  default: {
    props: ['ws', 'now', 'reorder'],
    emits: ['reorder-move', 'reorder-key', 'grip-down', 'grip-cancel-hold', 'toggle-plegada'],
    render(this: { ws: Workspace }) {
      return h('div', { class: 'ws', 'data-ws-id': this.ws.id })
    },
  },
}))
vi.mock('./LimpiezaChip.vue', () => ({ default: { render: () => null } }))
vi.mock('./MudanzaChip.vue', () => ({ default: { render: () => null } }))
vi.mock('./MudanzaSheet.vue', () => ({ default: { render: () => null } }))
vi.mock('./NuevaTerminalSheet.vue', () => ({ default: { render: () => null } }))
vi.mock('./RetomarSesionSheet.vue', () => ({ default: { render: () => null } }))
vi.mock('./Icon.vue', () => ({ default: { render: () => null } }))
vi.mock('./ViewFrame.vue', () => ({
  default: { props: ['title'], render(this: { $slots: { default?: () => unknown } }) { return this.$slots.default?.() } },
}))
vi.mock('./EmptyState.vue', () => ({ default: { render: () => null } }))

const { default: BoardPanel } = await import('./BoardPanel.vue')

const mk = (i: number, extra: Partial<Workspace['tabs'][0]['agents'][0]> | null = null): Workspace => ({
  id: `s${i}`,
  number: i,
  label: `s${i}`,
  pinned: false,
  status: 'idle',
  tabs: [
    {
      id: `s${i}:t1`,
      label: '1',
      agents: extra
        ? [{ pane_id: `s${i}:p1`, kind: 'claude', status: 'idle', session_id: 's', title: 't', doing: '', pending: '', asks_user: false, last_activity: null, ...extra }]
        : [],
    },
  ],
})

const render = async () => {
  const html = await renderToString(createSSRApp({ render: () => h(BoardPanel) }))
  return { html, ids: [...html.matchAll(/data-ws-id="([^"]+)"/g)].map((m) => m[1]) }
}

const poner = (ws: Workspace[]) => {
  boardRef.value = { updated_at: new Date().toISOString(), focused_tab_id: null, self_pane_id: null, workspaces: ws, terminales: 'ok', conflictos: [], caidos: [] }
}

describe('BoardPanel plegado', () => {
  it('con 30 o menos tarjetas no hay botón', async () => {
    poner(Array.from({ length: 30 }, (_, i) => mk(i)))
    const { html, ids } = await render()
    expect(ids).toHaveLength(30)
    expect(html).not.toContain('Ver ')
  })

  it('muestra 30 tarjetas y "Ver N más" con el resto', async () => {
    poner(Array.from({ length: 40 }, (_, i) => mk(i)))
    const { html, ids } = await render()
    expect(ids).toHaveLength(30)
    expect(html).toContain('Ver 10 más')
  })

  it('las tarjetas con algo pendiente siempre se ven, aunque pasen del tope', async () => {
    const ws = Array.from({ length: 40 }, (_, i) => (i >= 4 && i < 37 ? mk(i, [{ asks_user: true }, { status: 'blocked' as const }, { unread: true }][i % 3]) : mk(i)))
    poner(ws)
    const { html, ids } = await render()
    for (let i = 4; i < 37; i++) expect(ids).toContain(`s${i}`)
    expect(ids).toHaveLength(37)
    expect(html).toContain('Ver 3 más')
  })

  it('"Ver N más" no aparece si lo que sobra ya se ve por pendiente', async () => {
    poner(Array.from({ length: 31 }, (_, i) => mk(i, { unread: true })))
    const { html, ids } = await render()
    expect(ids).toHaveLength(31)
    expect(html).not.toContain('Ver ')
  })
})
