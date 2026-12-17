// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./app', async () => {
  const { shallowRef } = await import('vue')
  return { boardState: shallowRef({ connection: 'live' }), diarioEvent: shallowRef(null), confirmarBuenDia: async () => undefined }
})

vi.mock('../lib/viewport', async () => {
  const { ref } = await import('vue')
  return { desktop: ref(false) }
})

const mostrarAvisoApp = vi.fn()
vi.mock('./notchAvisos', () => ({ mostrarAvisoApp: (a: unknown) => mostrarAvisoApp(a) }))

type Tauri =NonNullable<Window['__TAURI__']>

describe('iniciarEscuchaNotas', () => {
  beforeEach(() => {
    vi.resetModules()
  })
  afterEach(() => {
    delete (window as { __TAURI__?: unknown }).__TAURI__
  })

  it('notch-listo se emite recién después de registrar barra-abrir y app-actualizada', async () => {
    const orden: string[] = []
    const registros: Record<string, () => void> = {}
    const listen = vi.fn((nombre: string) => {
      orden.push(`listen:${nombre}`)
      return new Promise<unknown>((r) => {
        registros[nombre] = () => r(() => undefined)
      })
    })
    const emit = vi.fn(() => {
      orden.push('emit')
      return Promise.resolve()
    })
    ;(window as { __TAURI__?: Tauri }).__TAURI__ = { event: { listen, emit } }
    const { iniciarEscuchaNotas } = await import('./notch')
    iniciarEscuchaNotas()
    await Promise.resolve()
    expect(Object.keys(registros).sort()).toEqual(['app-actualizada', 'barra-abrir'])
    registros['barra-abrir']()
    await new Promise((r) => setTimeout(r, 0))
    expect(emit).not.toHaveBeenCalled()
    registros['app-actualizada']()
    await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('notch-listo'))
    expect(orden.at(-1)).toBe('emit')
    expect(emit).toHaveBeenCalledTimes(1)
  })

  it('con barra-abrir registrada primero también espera a app-actualizada', async () => {
    const registros: Record<string, () => void> = {}
    const listen = vi.fn((nombre: string) => new Promise<unknown>((r) => {
      registros[nombre] = () => r(() => undefined)
    }))
    const emit = vi.fn(() => Promise.resolve())
    ;(window as { __TAURI__?: Tauri }).__TAURI__ = { event: { listen, emit } }
    const { iniciarEscuchaNotas } = await import('./notch')
    iniciarEscuchaNotas()
    registros['barra-abrir']()
    await new Promise((r) => setTimeout(r, 0))
    expect(emit).not.toHaveBeenCalled()
    registros['app-actualizada']()
    await vi.waitFor(() => expect(emit).toHaveBeenCalledWith('notch-listo'))
  })

  it('app-actualizada muestra el texto limpio como aviso del notch', async () => {
    const callbacks: Record<string, (e: { payload: unknown }) => void> = {}
    const listen = vi.fn((nombre: string, cb: (e: { payload: unknown }) => void) => {
      callbacks[nombre] = cb
      return Promise.resolve(() => undefined)
    })
    ;(window as { __TAURI__?: Tauri }).__TAURI__ = { event: { listen, emit: vi.fn(() => Promise.resolve()) } }
    const { iniciarEscuchaNotas } = await import('./notch')
    iniciarEscuchaNotas()
    await new Promise((r) => setTimeout(r, 0))
    mostrarAvisoApp.mockClear()
    callbacks['app-actualizada']({ payload: 42 })
    callbacks['app-actualizada']({ payload: 'Se actualizó a la versión 0.2.0\u0000' })
    await vi.waitFor(() => expect(mostrarAvisoApp).toHaveBeenCalledTimes(1))
    expect(mostrarAvisoApp.mock.calls[0][0]).toMatchObject({ kind: 'done', titulo: 'Se actualizó a la versión 0.2.0 terminó' })
  })

  it('barra-abrir con el panel cerrado lo abre y sube enfocarBarra; abierto, solo enfoca', async () => {
    const callbacks: Record<string, (e: { payload: unknown }) => void> = {}
    const listen = vi.fn((nombre: string, cb: (e: { payload: unknown }) => void) => {
      callbacks[nombre] = cb
      return Promise.resolve(() => undefined)
    })
    ;(window as { __TAURI__?: Tauri }).__TAURI__ = { event: { listen, emit: vi.fn(() => Promise.resolve()) } }
    const { iniciarEscuchaNotas, modo, enfocarBarra } = await import('./notch')
    iniciarEscuchaNotas()
    await new Promise((r) => setTimeout(r, 0))
    expect(modo.value).toBe('cerrado')
    const antes = enfocarBarra.value
    callbacks['barra-abrir']({ payload: null })
    expect(modo.value).toBe('panel')
    expect(enfocarBarra.value).toBe(antes + 1)
    callbacks['barra-abrir']({ payload: null })
    expect(modo.value).toBe('panel')
    expect(enfocarBarra.value).toBe(antes + 2)
  })

  it('fuera de Windows no rompe ni avisa', async () => {
    const { iniciarEscuchaNotas } = await import('./notch')
    expect(() => iniciarEscuchaNotas()).not.toThrow()
  })

  it('si la escucha falla no avisa listo', async () => {
    const emit = vi.fn(() => Promise.resolve())
    const listen = vi.fn(() => Promise.reject(new Error('no')))
    ;(window as { __TAURI__?: Tauri }).__TAURI__ = { event: { listen, emit } }
    const { iniciarEscuchaNotas } = await import('./notch')
    iniciarEscuchaNotas()
    await new Promise((r) => setTimeout(r, 0))
    expect(emit).not.toHaveBeenCalled()
  })
})
