import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Agent } from '../api/types'

vi.mock('../motion', () => ({
  gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {}, burst: () => {}, ring: () => {},
}))
vi.mock('../state/app', () => ({
  highlight: { value: null }, loadDigest: vi.fn(), orderFromSession: vi.fn(), viewRequest: { value: null },
}))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('../state/session', () => ({ openSessionChat: vi.fn(), openSessionId: { value: null } }))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/time', () => ({ ago: () => 'hace 1 min', useNow: () => ref(Date.now()) }))
vi.mock('../state/mrs', () => ({ irAMr: vi.fn(), mrDeSesion: () => null }))
vi.mock('../state/terminalVivo', () => ({ abrirVivo: vi.fn(), loadTerminalConfig: vi.fn(), vivoHabilitado: { value: false } }))
vi.mock('../state/terminalActions', () => ({ tconfig: { value: null } }))
vi.mock('./SessionPreview.vue', () => ({ default: { render: () => null } }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon' }) } } }))
vi.mock('./StatusPill.vue', () => ({ default: { render: () => null } }))
vi.mock('./MrPipe.vue', () => ({ default: { render: () => null } }))
vi.mock('./CtxRing.vue', () => ({ default: { render: () => null } }))

import AgentRow from './AgentRow.vue'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'terminal_4', kind: 'claude', status: 'working', session_id: 's1', title: 'Sesión', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})

const render = (a: Agent, hideStatus = false) =>
  renderToString(createSSRApp({ render: () => h(AgentRow, { agent: a, wsLabel: 'W', now: Date.now(), hideStatus }) }))

describe('AgentRow: avatar-anillo de 16 px', () => {
  it('va antes del título, decorativo', async () => {
    const html = await render(agente())
    expect(html).toMatch(/<span class="avatar-anillo[^"]*"[^>]*aria-hidden="true"[^>]*><canvas/)
    expect(html.indexOf('avatar-anillo')).toBeLessThan(html.indexOf('class="title"'))
  })

  it('con la tarjeta de una sola sesión (hideStatus) no se repite: va en la cabecera de la tarjeta', async () => {
    expect(await render(agente(), true)).not.toContain('avatar-anillo')
  })
})
