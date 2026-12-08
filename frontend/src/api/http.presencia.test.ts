import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpApi } from './http'

class FakeES {
  static last: FakeES | null = null
  readyState = 1
  listeners: Record<string, Array<() => void>> = {}
  constructor() {
    FakeES.last = this
  }
  addEventListener(t: string, fn: () => void) {
    ;(this.listeners[t] ??= []).push(fn)
  }
  close() {}
  abrir() {
    this.listeners.open?.forEach((fn) => fn())
    this.listeners.ping?.forEach((fn) => (fn as (ev: unknown) => void)({ data: '{}' }))
  }
}

const cuerpos = (f: ReturnType<typeof vi.fn>) =>
  f.mock.calls.filter((c) => c[0] === '/api/presencia').map((c) => JSON.parse(c[1].body))

describe('presencia con endpoint push', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('EventSource', FakeES)
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn(), hasFocus: () => true })
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) })
    vi.stubGlobal('crypto', { randomUUID: () => 'dev-1' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('manda el endpoint de la suscripción cuando el navegador tiene una', async () => {
    const getSubscription = vi.fn().mockResolvedValue({ endpoint: 'https://fcm.googleapis.com/fcm/send/pc' })
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager: { getSubscription } }) } })
    createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() })
    FakeES.last!.abrir()
    await vi.waitFor(() => expect(cuerpos(fetchMock).some((b) => b.endpoint === 'https://fcm.googleapis.com/fcm/send/pc')).toBe(true))
  })

  it('vuelve a leer el endpoint en cada reporte: toma una suscripción nueva', async () => {
    const getSubscription = vi.fn().mockResolvedValue(null)
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager: { getSubscription } }) } })
    createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() })
    FakeES.last!.abrir()
    await vi.waitFor(() => expect(cuerpos(fetchMock).length).toBe(1))
    expect(cuerpos(fetchMock)[0]).not.toHaveProperty('endpoint')
    getSubscription.mockResolvedValue({ endpoint: 'https://fcm.googleapis.com/fcm/send/nueva' })
    FakeES.last!.listeners.build?.forEach((fn) => (fn as (ev: unknown) => void)({ data: '{}' }))
    await vi.waitFor(() => expect(cuerpos(fetchMock).at(-1)?.endpoint).toBe('https://fcm.googleapis.com/fcm/send/nueva'))
  })

  it('el endpoint que llega tarde no pisa al reporte de ocultarse que salió después', async () => {
    let soltar: (v: unknown) => void = () => {}
    const getSubscription = vi.fn().mockReturnValue(new Promise((r) => (soltar = r)))
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: vi.fn().mockResolvedValue({ pushManager: { getSubscription } }) } })
    const hide = vi.fn()
    ;(window as unknown as { addEventListener: (t: string, fn: () => void) => void }).addEventListener = (t, fn) => {
      if (t === 'pagehide') hide.mockImplementation(fn)
    }
    createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() })
    FakeES.last!.abrir()
    hide()
    soltar({ endpoint: 'https://fcm.googleapis.com/fcm/send/pc' })
    await new Promise((r) => setTimeout(r, 0))
    expect(cuerpos(fetchMock).map((b) => b.visible)).toEqual([true, false])
  })

  it('sin service worker no manda endpoint', async () => {
    vi.stubGlobal('navigator', {})
    createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn() })
    FakeES.last!.abrir()
    await new Promise((r) => setTimeout(r, 0))
    const bodies = cuerpos(fetchMock)
    expect(bodies.length).toBeGreaterThan(0)
    expect(bodies.every((b) => !('endpoint' in b))).toBe(true)
  })
})
