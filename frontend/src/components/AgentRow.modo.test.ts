// @vitest-environment jsdom
import { h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Agent } from '../api/types'

const { irAPcEnviando, irAPcAviso, irAPcSesion } = await vi.hoisted(async () => {
  const { ref: r } = await import('vue')
  return {
    irAPcEnviando: r<Record<string, boolean>>({}),
    irAPcAviso: r<{ sid: string; texto: string; ok: boolean } | null>(null),
    irAPcSesion: (await import('vitest')).vi.fn(),
  }
})

vi.mock('../motion', () => ({
  gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {}, burst: () => {}, ring: () => {},
}))
vi.mock('../state/app', () => ({
  highlight: { value: null }, pasarAModoAuto: vi.fn(), loadDigest: vi.fn(), orderFromSession: vi.fn(), viewRequest: { value: null },
}))
vi.mock('../state/ordenTablero', () => ({
  silenciadasGuardado: ref<string[]>([]), silencioError: ref(null), silenciarSesion: vi.fn(),
}))
vi.mock('../state/irAPc', () => ({ irAPcEnviando, irAPcAviso, irAPcSesion: (...a: unknown[]) => irAPcSesion(...a) }))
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
vi.mock('./TerminalPinSheet.vue', () => ({
  default: {
    props: ['open', 'error', 'lockedUntil'],
    emits: ['submit', 'close'],
    render() {
      const self = this as any
      return h('div', { class: 'pin-stub' }, [
        h('p', { class: 'pin-error' }, self.error ?? ''),
        h('button', { class: 'pin-submit', onClick: () => self.$emit('submit', '43215678') }, 'ok'),
      ])
    },
  },
}))
vi.mock('./CtxRing.vue', () => ({ default: { render: () => null } }))

import AgentRow from './AgentRow.vue'
import { pasarAModoAuto } from '../state/app'
import { modoAutoPin } from '../state/modoAuto'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'g1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'Sesión', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const montar = (extra: Partial<Agent> = {}) => mount(AgentRow, { props: { agent: agente(extra), wsLabel: 'W', now: Date.now() } })

describe('AgentRow etiqueta de modo', () => {
  it.each([['default', 'Normal'], ['plan', 'Plan'], ['acceptEdits', 'Ediciones'], ['dontAsk', 'Sin preguntas']])(
    'con modo %s muestra %s',
    (modo, texto) => {
      const chip = montar({ modo }).get('.modo-chip')
      expect(chip.text()).toBe(texto)
      expect(chip.attributes('title')).toBe(`Modo de permisos: ${texto}`)
    },
  )

  it.each(['auto', 'bypassPermissions', 'raro', undefined])('con modo %s no muestra etiqueta', (modo) => {
    expect(montar({ modo }).find('.modo-chip').exists()).toBe(false)
  })
})

describe('AgentRow Pasar a automático', () => {
  const boton = 'button[aria-label="Pasar a automático"]'
  const pasar = pasarAModoAuto as ReturnType<typeof vi.fn>

  beforeEach(() => {
    pasar.mockReset()
    Object.assign(modoAutoPin, { open: false, busy: false, error: null, lockedUntil: null, sid: null })
  })

  it('aparece en una sesión de terminal propia con modo conocido', () => {
    expect(montar({ modo: 'default' }).find(boton).exists()).toBe(true)
  })

  it.each([
    ['modo auto', { modo: 'auto' }],
    ['sin modo', {}],
    ['terminal ajena', { modo: 'default', pane_id: 'w1:p1' }],
    ['no es claude', { modo: 'default', kind: 'shell' }],
  ])('no aparece con %s', (_n, extra) => {
    expect(montar(extra as Partial<Agent>).find(boton).exists()).toBe(false)
  })

  it('el click abre el PIN y el submit llama con sid y pin', async () => {
    const w = montar({ modo: 'default' })
    expect(w.find('.pin-stub').exists()).toBe(false)
    await w.get(boton).trigger('click')
    pasar.mockResolvedValue(undefined)
    await w.get('.pin-submit').trigger('click')
    expect(pasar).toHaveBeenCalledWith('s1', '43215678')
  })

  it('muestra el 409 del servidor', async () => {
    pasar.mockRejectedValue(new ApiError(409, 'Esperá a que termine'))
    const w = montar({ modo: 'default' })
    await w.get(boton).trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('Esperá a que termine'))
  })

  it('el 429 bloquea y avisa', async () => {
    pasar.mockRejectedValue(new ApiError(429, 'Demasiados intentos', 30))
    const w = montar({ modo: 'default' })
    await w.get(boton).trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('Demasiados intentos.'))
    expect(modoAutoPin.lockedUntil).toBeGreaterThan(Date.now())
  })

  it('el 403 muestra PIN incorrecto', async () => {
    pasar.mockRejectedValue(new ApiError(403, 'PIN incorrecto'))
    const w = montar({ modo: 'default' })
    await w.get(boton).trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('PIN incorrecto.'))
  })
})
