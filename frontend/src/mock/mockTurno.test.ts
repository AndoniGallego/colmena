// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const { createMockApi } = await import('./mockApi')

describe('mock · turno en curso', () => {
  it('una sesión trabajando termina el hilo con la herramienta que corre y su turno arrancó hace poco', async () => {
    const api = createMockApi(() => {})
    const page = await api.getTranscript('mock-wC-p2', undefined, 1000)
    expect(page.items[page.items.length - 1].kind).toBe('tool')
    const desde = Date.now() - Date.parse(page.turno_ts ?? '')
    expect(desde).toBeGreaterThan(0)
    expect(desde).toBeLessThan(5 * 60_000)
  })

  it('una sesión quieta no inventa herramienta en curso', async () => {
    const api = createMockApi(() => {})
    const board = await api.getBoard()
    const quieta = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).find((a) => a.status === 'done' && a.session_id !== 'mock-w1-p1')!
    const page = await api.getTranscript(quieta.session_id!, undefined, 1000)
    expect(page.items[page.items.length - 1].kind).not.toBe('tool')
  })
})
