// @vitest-environment jsdom
import { h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type PermisosAjustes } from '../api/types'

const { permisosAjustesEvent, getPermisosAjustes, setPermisosAjustes } = await vi.hoisted(async () => {
  const { shallowRef } = await import('vue')
  const { vi: v } = await import('vitest')
  return {
    permisosAjustesEvent: shallowRef<{ ajustes: unknown; n: number } | null>(null),
    getPermisosAjustes: v.fn(),
    setPermisosAjustes: v.fn(),
  }
})

vi.mock('../state/app', () => ({ permisosAjustesEvent, getPermisosAjustes, setPermisosAjustes }))
vi.mock('./TerminalPinSheet.vue', () => ({
  default: {
    props: ['open', 'error', 'lockedUntil'],
    emits: ['submit', 'close'],
    render() {
      const self = this as any
      if (!self.open) return null
      return h('div', { class: 'pin-stub' }, [
        h('p', { class: 'pin-error' }, self.error ?? ''),
        h('button', { class: 'pin-submit', onClick: () => self.$emit('submit', '43215678') }, 'ok'),
      ])
    },
  },
}))

import PermisosInterruptor from './PermisosInterruptor.vue'

const ajustes = (extra: Partial<PermisosAjustes> = {}): PermisosAjustes => ({ desde_app: false, origen: 'app', espera: 120, ...extra })
const montar = async () => {
  const w = mount(PermisosInterruptor)
  await flushPromises()
  return w
}
const interruptor = (w: Awaited<ReturnType<typeof montar>>) => w.get('[role="switch"]')

describe('PermisosInterruptor', () => {
  beforeEach(() => {
    getPermisosAjustes.mockReset().mockResolvedValue(ajustes())
    setPermisosAjustes.mockReset()
    permisosAjustesEvent.value = null
  })

  it('muestra el estado inicial y la espera', async () => {
    const w = await montar()
    expect(interruptor(w).attributes('aria-checked')).toBe('false')
    expect(w.text()).toContain('Espera: 120 s')
    expect(w.text()).not.toContain('config.toml')
  })

  it('avisa cuando el valor viene de config.toml', async () => {
    getPermisosAjustes.mockResolvedValue(ajustes({ origen: 'config' }))
    expect((await montar()).text()).toContain('config.toml')
  })

  it('prender abre el PIN y el submit lo manda', async () => {
    setPermisosAjustes.mockResolvedValue(ajustes({ desde_app: true }))
    const w = await montar()
    expect(w.find('.pin-stub').exists()).toBe(false)
    await interruptor(w).trigger('click')
    expect(setPermisosAjustes).not.toHaveBeenCalled()
    await w.get('.pin-submit').trigger('click')
    await flushPromises()
    expect(setPermisosAjustes).toHaveBeenCalledWith(true, '43215678')
    expect(interruptor(w).attributes('aria-checked')).toBe('true')
  })

  it('apagar llama sin PIN y sin abrir la hoja', async () => {
    getPermisosAjustes.mockResolvedValue(ajustes({ desde_app: true }))
    setPermisosAjustes.mockResolvedValue(ajustes({ desde_app: false }))
    const w = await montar()
    await interruptor(w).trigger('click')
    await flushPromises()
    expect(setPermisosAjustes).toHaveBeenCalledWith(false)
    expect(w.find('.pin-stub').exists()).toBe(false)
    expect(interruptor(w).attributes('aria-checked')).toBe('false')
  })

  it.each([
    [new ApiError(403, 'PIN incorrecto'), 'PIN incorrecto.'],
    [new ApiError(429, 'Demasiados intentos', 30), 'Demasiados intentos.'],
  ])('un rechazo del PIN deja el interruptor apagado y muestra el error', async (error, texto) => {
    setPermisosAjustes.mockRejectedValue(error)
    const w = await montar()
    await interruptor(w).trigger('click')
    await w.get('.pin-submit').trigger('click')
    await flushPromises()
    expect(interruptor(w).attributes('aria-checked')).toBe('false')
    expect(w.get('.pin-error').text()).toBe(texto)
  })

  it('el evento del servidor sincroniza el interruptor', async () => {
    const w = await montar()
    permisosAjustesEvent.value = { ajustes: ajustes({ desde_app: true }), n: 1 }
    await flushPromises()
    expect(interruptor(w).attributes('aria-checked')).toBe('true')
  })
})
