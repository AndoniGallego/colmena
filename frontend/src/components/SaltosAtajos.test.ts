// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Workspace } from '../api/types'

const abrir = vi.fn()
const abierta = ref<string | null>(null)
const tablero = ref<{ workspaces: Workspace[] } | null>(null)

vi.mock('../lib/viewport', () => ({ desktop: ref(true) }))
vi.mock('../state/ordenTablero', () => ({ ordenGuardado: ref([]), ordenPestanasGuardado: ref({}) }))
vi.mock('../state/app', () => ({ boardState: { get value() { return { board: tablero.value } } } }))
vi.mock('../state/session', () => ({
  openSessionChat: (id: string) => abrir(id),
  get openSessionId() { return abierta },
}))

const ag = (sid: string, o: Partial<Agent> = {}): Agent =>
  ({ pane_id: `p-${sid}`, session_id: sid, status: 'idle', asks_user: false, termino: false, ...o }) as unknown as Agent
const ws = (id: string, n: number, ...agents: Agent[]): Workspace =>
  ({ id, number: n, label: id, pinned: false, status: 'idle', tabs: [{ id: `${id}t`, label: 't', agents }] }) as unknown as Workspace

const tecla = (code: string, o: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...o })
  window.dispatchEvent(e)
  return e
}

const { default: SaltosAtajos } = await import('./SaltosAtajos.vue')
const { capturandoAtajo, atajosGuardados } = await import('../state/atajosEstado')
const { numerosDeSalto } = await import('../state/saltos')

describe('SaltosAtajos', () => {
  let w: ReturnType<typeof mount>
  beforeEach(() => {
    abrir.mockClear()
    abierta.value = null
    // 'a' tiene una sesión que terminó: va primero en el orden visible
    tablero.value = { workspaces: [ws('a', 1, ag('a1'), ag('a2', { termino: true })), ws('b', 2, ag('b1'))] }
    capturandoAtajo.value = false
    atajosGuardados.value = {}
    numerosDeSalto.value = 'nada'
    window.matchMedia = ((q: string) => ({ matches: true, media: q })) as never
    w = mount(SaltosAtajos)
  })
  afterEach(() => {
    w.unmount()
    vi.useRealTimers()
  })

  it('Alt+N no le llega a la terminal ni a otros listeners', () => {
    const terminal = document.body.appendChild(document.createElement('textarea'))
    const otro = vi.fn()
    terminal.addEventListener('keydown', otro)
    terminal.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit1', altKey: true, bubbles: true, cancelable: true }))
    terminal.remove()
    expect(abrir).toHaveBeenCalledWith('a2')
    expect(otro).not.toHaveBeenCalled()
  })

  it('sin sesión abierta, Alt+N abre la sesión que espera de la tarjeta N y frena el evento', () => {
    const e = tecla('Digit1', { altKey: true })
    expect(abrir).toHaveBeenCalledWith('a2')
    expect(e.defaultPrevented).toBe(true)
  })

  it('Alt+2 sin sesiones que esperan abre la primera de esa tarjeta', () => {
    tecla('Digit2', { altKey: true })
    expect(abrir).toHaveBeenCalledWith('b1')
  })

  it('tarjeta inexistente: no hace nada ni frena el evento', () => {
    const e = tecla('Digit7', { altKey: true })
    expect(abrir).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })

  it('sin Alt, o con Ctrl o Meta, no actúa', () => {
    tecla('Digit1')
    tecla('Digit1', { altKey: true, ctrlKey: true })
    tecla('Digit1', { altKey: true, shiftKey: true, metaKey: true })
    expect(abrir).not.toHaveBeenCalled()
  })

  it('anda con el foco en un campo de texto', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2', altKey: true, bubbles: true, cancelable: true }))
    expect(abrir).toHaveBeenCalledWith('b1')
    input.remove()
  })

  it('Alt+0 abre la próxima que espera', () => {
    const e = tecla('Digit0', { altKey: true })
    expect(abrir).toHaveBeenLastCalledWith('a2')
    expect(e.defaultPrevented).toBe(true)
  })

  it('Alt+0 sin ninguna esperando no hace nada', () => {
    tablero.value = { workspaces: [ws('b', 2, ag('b1'))] }
    const e = tecla('Digit0', { altKey: true })
    expect(abrir).not.toHaveBeenCalled()
    expect(e.defaultPrevented).toBe(false)
  })

  it('Alt+0 respeta el atajo cambiado', () => {
    atajosGuardados.value = { 'proxima-espera': 'alt+9' }
    tecla('Digit0', { altKey: true })
    expect(abrir).not.toHaveBeenCalled()
    tecla('Digit9', { altKey: true })
    expect(abrir).toHaveBeenCalledWith('a2')
  })

  it('no actúa mientras se captura un atajo', () => {
    capturandoAtajo.value = true
    tecla('Digit1', { altKey: true })
    tecla('Digit0', { altKey: true })
    expect(abrir).not.toHaveBeenCalled()
  })

  it('muestra los números tras 250 ms con Alt y los oculta al soltarlo', () => {
    vi.useFakeTimers()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true }))
    vi.advanceTimersByTime(200)
    expect(numerosDeSalto.value).toBe('nada')
    vi.advanceTimersByTime(60)
    expect(numerosDeSalto.value).toBe('tarjetas')
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', code: 'AltLeft' }))
    expect(numerosDeSalto.value).toBe('nada')
  })

  it('otra tecla antes de los 250 ms cancela la espera', () => {
    vi.useFakeTimers()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true }))
    tecla('Tab', { altKey: true })
    vi.advanceTimersByTime(400)
    expect(numerosDeSalto.value).toBe('nada')
  })

  it('blur y visibilitychange los ocultan', () => {
    numerosDeSalto.value = 'tarjetas'
    window.dispatchEvent(new Event('blur'))
    expect(numerosDeSalto.value).toBe('nada')
    numerosDeSalto.value = 'tarjetas'
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(numerosDeSalto.value).toBe('nada')
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })

  describe('con una sesión abierta', () => {
    beforeEach(() => {
      abierta.value = 'a1'
    })

    it('Alt+2 abre la 2ª sesión de la tarjeta abierta', () => {
      const e = tecla('Digit2', { altKey: true })
      expect(abrir).toHaveBeenCalledWith('a2')
      expect(e.defaultPrevented).toBe(true)
    })

    it('Alt+3 sin tercera sesión: no hace nada ni frena', () => {
      const e = tecla('Digit3', { altKey: true })
      expect(abrir).not.toHaveBeenCalled()
      expect(e.defaultPrevented).toBe(false)
    })

    it('Alt+Shift+2 abre la tarjeta 2', () => {
      const e = tecla('Digit2', { altKey: true, shiftKey: true })
      expect(abrir).toHaveBeenCalledWith('b1')
      expect(e.defaultPrevented).toBe(true)
    })

    it('Alt muestra números de sesiones; Alt+Shift, de tarjetas, sin nueva espera', () => {
      vi.useFakeTimers()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true }))
      vi.advanceTimersByTime(260)
      expect(numerosDeSalto.value).toBe('sesiones')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', altKey: true, shiftKey: true }))
      expect(numerosDeSalto.value).toBe('tarjetas')
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', altKey: true }))
      expect(numerosDeSalto.value).toBe('sesiones')
    })

    it('Shift antes de que termine la espera no la cancela y muestra tarjetas', () => {
      vi.useFakeTimers()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true }))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', altKey: true, shiftKey: true }))
      vi.advanceTimersByTime(260)
      expect(numerosDeSalto.value).toBe('tarjetas')
    })
  })

  it('sin sesión abierta, Alt muestra números de tarjetas', () => {
    vi.useFakeTimers()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', code: 'AltLeft', altKey: true }))
    vi.advanceTimersByTime(260)
    expect(numerosDeSalto.value).toBe('tarjetas')
  })
})
