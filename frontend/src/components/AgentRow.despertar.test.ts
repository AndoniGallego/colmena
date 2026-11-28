// @vitest-environment jsdom
import { h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '../api/types'

const { reloj, abrirDespertar } = await vi.hoisted(async () => {
  const { ref: r } = await import('vue')
  return { reloj: r(''), abrirDespertar: (await import('vitest')).vi.fn() }
})

vi.mock('../state/despertadores', () => ({
  relojDeSesion: () => reloj.value,
  abrirDespertar: (...a: unknown[]) => abrirDespertar(...a),
}))
vi.mock('../motion', () => ({
  gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {}, burst: () => {}, ring: () => {},
}))
vi.mock('../state/app', () => ({
  highlight: { value: null }, loadDigest: vi.fn(), orderFromSession: vi.fn(), viewRequest: { value: null },
}))
vi.mock('../state/ordenTablero', () => ({
  silenciadasGuardado: { value: [] }, silencioError: { value: null }, silenciarSesion: vi.fn(),
}))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('../state/session', () => ({ openSessionChat: vi.fn(), openSessionId: { value: null } }))
vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/time', () => ({ ago: () => 'hace 1 min', useNow: () => ref(Date.now()) }))
vi.mock('../state/mrs', () => ({ irAMr: vi.fn(), mrDeSesion: () => null }))
vi.mock('../state/mudanza', () => ({ abrirMudanza: vi.fn(), puedeMudar: () => false }))
vi.mock('../state/terminalVivo', () => ({ abrirVivo: vi.fn(), loadTerminalConfig: vi.fn(), vivoHabilitado: { value: false } }))
vi.mock('../state/terminalActions', () => ({ tconfig: { value: null } }))
vi.mock('./SessionPreview.vue', () => ({ default: { render: () => null } }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon', 'data-name': (this as any).name }) } } }))
vi.mock('./StatusPill.vue', () => ({ default: { render: () => null } }))
vi.mock('./MrPipe.vue', () => ({ default: { render: () => null } }))
vi.mock('./CtxRing.vue', () => ({ default: { render: () => null } }))

import AgentRow from './AgentRow.vue'

const agente: Agent = {
  pane_id: 'w1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'Sesión', doing: '', pending: '',
  asks_user: false, last_activity: null,
}

const montar = () => mount(AgentRow, { props: { agent: agente, wsLabel: 'W', now: Date.now() } })

describe('AgentRow despertador', () => {
  beforeEach(() => {
    abrirDespertar.mockReset()
    reloj.value = ''
  })

  it('sin despertador no hay relojito, pero el cajón ofrece «Despertar…»', async () => {
    const w = montar()
    expect(w.find('.despertar-ind').exists()).toBe(false)
    await w.get('button[aria-label="Programar un despertador"]').trigger('click')
    expect(abrirDespertar).toHaveBeenCalledWith('w1:p1', 'Sesión')
  })

  it('con uno pendiente muestra el relojito con la hora y tocarlo abre la hoja', async () => {
    reloj.value = '15:30'
    const w = montar()
    const b = w.get('button.despertar-ind')
    expect(b.text()).toContain('15:30')
    expect(b.attributes('aria-label')).toBe('Despertador 15:30: ver o cambiar')
    await b.trigger('click')
    expect(abrirDespertar).toHaveBeenCalledWith('w1:p1', 'Sesión')
  })
})
