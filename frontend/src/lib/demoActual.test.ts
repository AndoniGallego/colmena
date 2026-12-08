import { describe, expect, it } from 'vitest'
import { bloquearRedEnDemo } from './demoActual'

describe('bloquearRedEnDemo', () => {
  it('asigna el fetch que se le pasa', () => {
    const win = { fetch: (() => Promise.reject(new Error('salió a la red'))) as typeof fetch }
    const f = (() => Promise.resolve(new Response('{}'))) as typeof fetch
    bloquearRedEnDemo(win, f)
    expect(win.fetch).toBe(f)
  })
})
