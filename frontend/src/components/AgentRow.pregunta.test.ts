// @vitest-environment jsdom
import { h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
vi.mock('./StatusPill.vue', () => ({
  default: {
    props: ['status', 'label'],
    render(this: { status: string; label?: string }) {
      return h('span', { class: 'pill-mock', 'data-status': this.status, 'data-label': this.label })
    },
  },
}))
vi.mock('./MrPipe.vue', () => ({ default: { render: () => null } }))
vi.mock('./CtxRing.vue', () => ({ default: { render: () => null } }))

import AgentRow from './AgentRow.vue'
import { openSessionChat } from '../state/session'
import { marcarRetomado, soltarRetomado } from '../state/retomando'

const agente: Agent = {
  pane_id: 'w1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'Sesión', doing: '', pending: '',
  asks_user: false, last_activity: null,
}
const montar = (extra: Partial<Agent> = {}) => mount(AgentRow, { props: { agent: { ...agente, ...extra }, wsLabel: 'W', now: Date.now() } })

describe('AgentRow: Te necesita', () => {
  beforeEach(() => vi.mocked(openSessionChat).mockClear())

  it('tocar "Te pregunta" abre el chat de esa sesión', async () => {
    const w = montar({ session_id: 's9', asks_user: true })
    await w.get('[aria-label="Abrir el chat de la sesión"]').trigger('click')
    expect(openSessionChat).toHaveBeenCalledWith('s9')
  })

  it('trabajando y con pregunta muestra un solo estado: "Te necesita", con el motivo chico', () => {
    const w = montar({ status: 'working', asks_user: true })
    const pills = w.findAll('.pill-mock')
    expect(pills).toHaveLength(1)
    expect(pills[0]!.attributes('data-status')).toBe('necesita')
    expect(w.get('.motivo').text()).toBe('Te pregunta')
  })

  it('bloqueado y con pregunta muestra un solo estado: "Te necesita" por un permiso', () => {
    const w = montar({ status: 'blocked', asks_user: true })
    const pills = w.findAll('.pill-mock')
    expect(pills).toHaveLength(1)
    expect(pills[0]!.attributes('data-status')).toBe('necesita')
    expect(w.get('.motivo').text()).toBe('Espera un permiso')
    expect(w.findAll('[aria-label="Abrir el permiso de la sesión"]')).toHaveLength(1)
  })

  it('bloqueado por un permiso: el botón dice "Revisar permiso", no "Responder", y no ofrece marcar leído', async () => {
    const w = montar({ session_id: 's7', status: 'blocked', asks_user: true })
    const b = w.get('button.respond')
    expect(b.text()).toBe('Revisar permiso')
    expect(w.find('button.marcar-leido').exists()).toBe(false)
    await b.trigger('click')
    expect(openSessionChat).toHaveBeenCalledWith('s7')
  })

  it('recién aprobado: la píldora pasa a "Retomando…" y ya no ofrece revisar el permiso', () => {
    marcarRetomado('s8')
    const w = montar({ session_id: 's8', status: 'blocked', asks_user: true })
    const pill = w.get('.pill-mock')
    expect(pill.attributes('data-status')).toBe('trabajando')
    expect(pill.attributes('data-label')).toBe('Retomando…')
    expect(w.find('button.respond').exists()).toBe(false)
    soltarRetomado('s8')
  })

  it('el botón para contestar no repite el estado: dice "Responder"', () => {
    const w = montar({ asks_user: true })
    expect(w.get('[aria-label="Abrir el chat de la sesión"]').text()).toBe('Responder')
  })

  it('no ofrece pedirle a Centinela', () => {
    expect(montar().html()).not.toMatch(/Centinela/)
  })
})

describe('AgentRow: cuatro estados, sin «Marcar leído» ni «Pendiente»', () => {
  it('con pregunta no ofrece marcar leído: la sesión sigue en Te necesita hasta que la contestás', () => {
    const w = montar({ session_id: 's9', asks_user: true })
    expect(w.find('button.marcar-leido').exists()).toBe(false)
    expect(w.text()).not.toMatch(/Marcar leído|Pendiente|Nueva respuesta/)
  })

  it('terminó con un estado limpio: píldora Terminó; quieta: sin píldora', () => {
    expect(montar({ status: 'idle', termino: true, estado: { hizo: 'Listo' } }).get('.pill-mock').attributes('data-status')).toBe('termino')
    expect(montar({ status: 'idle' }).find('.pill-mock').exists()).toBe(false)
    expect(montar({ status: 'done' }).find('.pill-mock').exists()).toBe(false)
  })

  it('quieta con abejas trabajando sigue «Trabajando»; ya no hay «En segundo plano»', () => {
    const w = montar({ status: 'idle', subagentes_trabajando: 2 })
    expect(w.get('.pill-mock').attributes('data-status')).toBe('trabajando')
    expect(w.text()).not.toMatch(/segundo plano|subagentes/i)
  })

  it('la reina lleva la palabra «Reina» y ningún ícono propio', () => {
    const w = mount(AgentRow, { props: { agent: agente, wsLabel: 'W', now: Date.now(), reina: true } })
    expect(w.get('.rol-reina').text()).toBe('Reina')
    expect(w.classes()).toContain('reina')
  })
})
