import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHttpApi } from './http'

type Listener = (ev: MessageEvent) => void
class FakeES {
  static last: FakeES | null = null
  listeners: Record<string, Listener[]> = {}
  readyState = 1
  constructor(public url: string) {
    FakeES.last = this
  }
  addEventListener(t: string, fn: Listener) {
    ;(this.listeners[t] ??= []).push(fn)
  }
  close() {}
  emit(t: string, data: string) {
    this.listeners[t]?.forEach((fn) => fn({ data } as MessageEvent))
  }
}

const respuesta = (cuerpo: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'content-type': 'application/json' } }))

describe('getDestinoNotch', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn(), hasFocus: () => true })
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [{ session_id: 's1' }, 's1'],
    [{ session_id: null }, null],
    [{ session_id: '' }, null],
    [{}, null],
  ])('%j → %j', async (cuerpo, esperado) => {
    vi.stubGlobal('fetch', respuesta(cuerpo))
    expect(await createHttpApi(() => {}).getDestinoNotch()).toBe(esperado)
  })
})

describe('subscribeBoard diario', () => {
  beforeEach(() => {
    FakeES.last = null
    vi.stubGlobal('EventSource', FakeES)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })))
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: vi.fn(), removeEventListener: vi.fn(), hasFocus: () => true })
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), matchMedia: () => ({ matches: false, addEventListener: vi.fn() }) })
    vi.stubGlobal('crypto', { randomUUID: () => 'dev-1' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('onDiario recibe version, abrir y error', () => {
    const onDiario = vi.fn()
    const off = createHttpApi(() => {}).subscribeBoard({ onBoard: vi.fn(), onState: vi.fn(), onDiario }, { presencia: false })
    const es = FakeES.last!
    es.emit('diario', JSON.stringify({ version: 3, abrir: true }))
    es.emit('diario', JSON.stringify({ version: 4, error: true }))
    es.emit('diario', JSON.stringify({ version: 'x' }))
    expect(onDiario.mock.calls).toEqual([[{ version: 3, abrir: true, error: false }], [{ version: 4, abrir: false, error: true }]])
    off()
  })
})
