// @vitest-environment jsdom
import { h, ref } from 'vue'
import { mount } from '@vue/test-utils'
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
vi.mock('../lib/time', () => ({ ago: () => 'hace 4 min', useNow: () => ref(Date.now()) }))
vi.mock('../state/mrs', () => ({ irAMr: vi.fn(), mrDeSesion: () => null }))
vi.mock('../state/terminalVivo', () => ({ abrirVivo: vi.fn(), loadTerminalConfig: vi.fn(), vivoHabilitado: { value: false } }))
vi.mock('../state/terminalActions', () => ({ tconfig: { value: null } }))
vi.mock('./SessionPreview.vue', () => ({ default: { render: () => null } }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon' }) } } }))
vi.mock('./StatusPill.vue', () => ({ default: { render: () => null } }))
vi.mock('./MrPipe.vue', () => ({ default: { render: () => null } }))
vi.mock('./CtxRing.vue', () => ({ default: { render: () => null } }))

import AgentRow from './AgentRow.vue'

const base: Agent = {
  pane_id: 'w1:p1', kind: 'claude', status: 'working', session_id: 's1', title: 'Sesión', doing: 'Armando el mapa', pending: '',
  asks_user: false, last_activity: null,
}
const montar = (a: Agent) => mount(AgentRow, { props: { agent: a, wsLabel: 'W', now: Date.now() } })

describe('AgentRow: las abejas no van como chip en la fila', () => {
  it('con subagentes trabajando la fila está «Trabajando» y no repite un chip: las abejas van en su línea de puntos', () => {
    const w = montar({ ...base, status: 'idle', subagentes_trabajando: 2 })
    expect(w.find('.subagentes-chip').exists()).toBe(false)
    expect(w.find('.agent').attributes('data-st')).toBe('working')
    expect(w.text()).not.toMatch(/agentes? de fondo/)
  })
  it('sin abejas y quieta queda en el tono quieto', () => expect(montar({ ...base, status: 'idle' }).find('.agent').attributes('data-st')).toBe('idle'))
})
