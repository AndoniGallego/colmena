import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cambiarPreferencia } from '../i18n'
import { createHttpApi } from './http'

class FakeES {
  static todas: FakeES[] = []
  readyState = 1
  cerrada = false
  constructor(public url: string) {
    FakeES.todas.push(this)
  }
  addEventListener() {}
  close() {
    this.cerrada = true
  }
}

describe('el EventSource toma el idioma de la pantalla', () => {
  beforeEach(() => {
    FakeES.todas = []
    cambiarPreferencia('es')
    vi.stubGlobal('EventSource', FakeES)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn(), hasFocus: () => true })
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) })
    vi.stubGlobal('crypto', { randomUUID: () => 'dev-1' })
    vi.stubGlobal('navigator', {})
  })
  afterEach(() => {
    cambiarPreferencia('es')
    vi.unstubAllGlobals()
  })

  it('al cambiar el idioma cierra la conexión y abre otra con idioma=en', async () => {
    const stop = createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() }, { presencia: false })
    expect(FakeES.todas).toHaveLength(1)
    expect(FakeES.todas[0].url).toContain('idioma=es')
    cambiarPreferencia('en')
    await vi.waitFor(() => expect(FakeES.todas).toHaveLength(2))
    expect(FakeES.todas[0].cerrada).toBe(true)
    expect(FakeES.todas[1].url).toContain('idioma=en')
    stop()
  })

  it('cerrada la suscripción, cambiar el idioma no reabre nada', async () => {
    const stop = createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() }, { presencia: false })
    stop()
    cambiarPreferencia('en')
    await new Promise((r) => setTimeout(r, 20))
    expect(FakeES.todas).toHaveLength(1)
  })
})
