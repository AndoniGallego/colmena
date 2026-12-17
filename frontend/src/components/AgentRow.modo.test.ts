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
  highlight: { value: null }, cambiarAutonomia: vi.fn(), loadDigest: vi.fn(), orderFromSession: vi.fn(), viewRequest: { value: null },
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
import { cambiarAutonomia } from '../state/app'
import { autonomiaSheet } from '../state/autonomia'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'g1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'Sesión', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const montar = (extra: Partial<Agent> = {}) => mount(AgentRow, { props: { agent: agente(extra), wsLabel: 'W', now: Date.now() } })

describe('AgentRow etiqueta de modo', () => {
  it.each([['default', 'Supervisada'], ['acceptEdits', 'Acepta ediciones'], ['plan', 'Plan'], ['dontAsk', 'Sin preguntas']])(
    'con modo %s muestra %s',
    (modo, texto) => {
      const chip = montar({ modo }).get('.modo-chip')
      expect(chip.text()).toBe(texto)
      expect(chip.attributes('title')).toBe(`Modo de permisos: ${texto}`)
    },
  )

  it('con auto, el nivel de arranque, no hay píldora; con los otros sí', () => {
    expect(montar({ modo: 'auto' }).find('.modo-chip').exists()).toBe(false)
    expect(montar({ modo: 'default' }).find('.modo-chip').exists()).toBe(true)
  })

  it.each(['bypassPermissions', 'raro', undefined])('con modo %s no muestra etiqueta', (modo) => {
    expect(montar({ modo }).find('.modo-chip').exists()).toBe(false)
  })
})

describe('AgentRow autonomía', () => {
  const cambiar = cambiarAutonomia as ReturnType<typeof vi.fn>

  beforeEach(() => {
    cambiar.mockReset()
    Object.assign(autonomiaSheet, { paso: null, busy: false, error: null, lockedUntil: null, sid: null, nivel: null })
  })

  it('ya no hay botón «Pasar a automático»; aparece el selector en una sesión de terminal propia', () => {
    const w = montar({ modo: 'default' })
    expect(w.find('button[aria-label="Pasar a automático"]').exists()).toBe(false)
    expect(w.find('[role="radiogroup"]').exists()).toBe(true)
  })

  it.each([
    ['terminal ajena', { modo: 'default', pane_id: 'w1:p1' }],
    ['no es claude', { modo: 'default', kind: 'shell' }],
  ])('no hay selector con %s', (_n, extra) => {
    expect(montar(extra as Partial<Agent>).find('[role="radiogroup"]').exists()).toBe(false)
  })

  it('un clic en Automática abre el PIN y no pliega ni despliega la fila', async () => {
    const w = montar({ modo: 'default' })
    const antes = w.get('.agent').classes().includes('open')
    await w.findAll('[role="radio"]')[2].trigger('click')
    expect(autonomiaSheet.paso).toBe('pin')
    expect(w.get('.agent').classes().includes('open')).toBe(antes)
  })

  it('elegir Automática abre el PIN y el submit llama con sid, nivel y pin', async () => {
    const w = montar({ modo: 'default' })
    await w.findAll('[role="radio"]')[2].trigger('click')
    cambiar.mockResolvedValue(undefined)
    await w.get('.pin-submit').trigger('click')
    expect(cambiar).toHaveBeenCalledWith('s1', 'auto', '43215678')
  })

  it('muestra el 409 del servidor', async () => {
    cambiar.mockRejectedValue(new ApiError(409, 'Esperá a que termine'))
    const w = montar({ modo: 'default' })
    await w.findAll('[role="radio"]')[2].trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('Esperá a que termine'))
  })

  it('el 429 bloquea y avisa', async () => {
    cambiar.mockRejectedValue(new ApiError(429, 'Demasiados intentos', 30))
    const w = montar({ modo: 'default' })
    await w.findAll('[role="radio"]')[2].trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('Demasiados intentos.'))
    expect(autonomiaSheet.lockedUntil).toBeGreaterThan(Date.now())
  })

  it('el 403 muestra PIN incorrecto', async () => {
    cambiar.mockRejectedValue(new ApiError(403, 'PIN incorrecto'))
    const w = montar({ modo: 'default' })
    await w.findAll('[role="radio"]')[2].trigger('click')
    await w.get('.pin-submit').trigger('click')
    await vi.waitFor(() => expect(w.get('.pin-error').text()).toBe('PIN incorrecto.'))
  })
})
