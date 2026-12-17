// @vitest-environment jsdom
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '../api/types'

const { desktop } = await vi.hoisted(async () => {
  const { ref: r } = await import('vue')
  return { desktop: r(true) }
})

vi.mock('../lib/viewport', () => ({ desktop }))
vi.mock('../state/app', () => ({ cambiarAutonomia: vi.fn() }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon' }) } } }))
vi.mock('./TerminalPinSheet.vue', () => ({
  default: {
    props: ['open'],
    emits: ['submit', 'close'],
    render() {
      const self = this as any
      return self.open ? h('button', { class: 'pin-submit', onClick: () => self.$emit('submit', '43215678') }, 'ok') : null
    },
  },
}))

import AutonomiaSelector from './AutonomiaSelector.vue'
import { cambiarAutonomia } from '../state/app'
import { autonomiaSheet } from '../state/autonomia'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'g1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'S', doing: '', pending: '',
  asks_user: false, last_activity: null, modo: 'default', ...extra,
})
const montar = (extra: Partial<Agent> = {}) =>
  mount(AutonomiaSelector, { props: { agent: agente(extra) }, attachTo: document.body, global: { stubs: { Teleport: true } } })
const cambiar = cambiarAutonomia as ReturnType<typeof vi.fn>

beforeEach(() => {
  desktop.value = true
  cambiar.mockReset()
  cambiar.mockResolvedValue(undefined)
  Object.assign(autonomiaSheet, { paso: null, busy: false, error: null, lockedUntil: null, sid: null, nivel: null })
})

describe('AutonomiaSelector en PC', () => {
  it('muestra los tres niveles y marca el actual con su ayuda', () => {
    const w = montar({ modo: 'acceptEdits' })
    const btns = w.findAll('[role="radio"]')
    expect(btns.map((b) => b.text())).toEqual(['Supervisada', 'Acepta ediciones', 'Automática'])
    expect(btns.map((b) => b.attributes('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(w.get('.auto-ayuda').text()).toContain('comandos y red')
  })

  it('elegir Automática abre la hoja de PIN y no llama todavía', async () => {
    const w = montar()
    await w.findAll('[role="radio"]')[2].trigger('click')
    expect(autonomiaSheet).toMatchObject({ paso: 'pin', sid: 's1', nivel: 'auto' })
    expect(cambiar).not.toHaveBeenCalled()
    await w.get('.pin-submit').trigger('click')
    expect(cambiar).toHaveBeenCalledWith('s1', 'auto', '43215678')
  })

  it('elegir Supervisada pide confirmar y llama sin PIN', async () => {
    const w = montar({ modo: 'auto' })
    await w.findAll('[role="radio"]')[0].trigger('click')
    expect(autonomiaSheet.paso).toBe('confirmar')
    await w.get('[data-autonomia-confirmar]').trigger('click')
    expect(cambiar).toHaveBeenCalledWith('s1', 'default', undefined)
  })

  it('elegir el nivel actual no hace nada', async () => {
    const w = montar({ modo: 'default' })
    await w.findAll('[role="radio"]')[0].trigger('click')
    expect(autonomiaSheet.paso).toBeNull()
    expect(cambiar).not.toHaveBeenCalled()
  })

  it.each([['working', 'Esperá a que termine'], ['blocked', 'Respondé el pedido pendiente primero']])(
    'con %s queda deshabilitado y dice por qué',
    async (status, motivo) => {
      const w = montar({ status: status as Agent['status'] })
      expect(w.findAll('[role="radio"]').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
      expect(w.get('.auto-ayuda').text()).toBe(motivo)
    },
  )

  it('con plan no marca ningún nivel', () => {
    const w = montar({ modo: 'plan' })
    expect(w.findAll('[role="radio"]').every((b) => b.attributes('aria-checked') === 'false')).toBe(true)
  })
})

describe('AutonomiaSelector en celular', () => {
  beforeEach(() => {
    desktop.value = false
  })

  it('el botón muestra el nivel actual y abre una hoja con tres filas', async () => {
    const w = montar({ modo: 'auto' })
    expect(w.get('.auto-abrir').text()).toContain('Automática')
    expect(w.find('.auto-fila').exists()).toBe(false)
    await w.get('.auto-abrir').trigger('click')
    const filas = w.findAll('.auto-fila')
    expect(filas).toHaveLength(3)
    expect(filas.map((f) => f.attributes('aria-checked'))).toEqual(['false', 'false', 'true'])
    expect(filas[0].text()).toContain('te pregunta todo'.replace('te', 'Te'))
  })

  it('tocar una fila distinta cierra la hoja y sigue el flujo', async () => {
    const w = montar({ modo: 'default' })
    await w.get('.auto-abrir').trigger('click')
    await w.findAll('.auto-fila')[2].trigger('click')
    expect(w.find('.auto-fila').exists()).toBe(false)
    expect(autonomiaSheet.paso).toBe('pin')
  })

  it('trabajando: las filas están deshabilitadas y se ve el motivo', async () => {
    const w = montar({ status: 'working' })
    await w.get('.auto-abrir').trigger('click')
    expect(w.findAll('.auto-fila').every((f) => f.attributes('disabled') !== undefined)).toBe(true)
    expect(w.get('.auto-motivo').text()).toBe('Esperá a que termine')
  })
})
