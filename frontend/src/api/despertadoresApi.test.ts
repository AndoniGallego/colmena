import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpDespertadoresApi, normalizeDespertadores } from './despertadoresApi'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, headers: new Headers() })

afterEach(() => vi.unstubAllGlobals())

describe('normalizeDespertadores', () => {
  it('se queda con los que tienen id, destino y estado; el origen sesión trae su nombre', () => {
    const items = normalizeDespertadores({ items: [
      { id: 'a'.repeat(32), texto: 'Hola', estado: 'pendiente', disparo: { tipo: 'en', minutos: 15 }, cuando_texto: '15:30',
        vence: 1700000000, destino: { pane_id: 'w1:p1', nombre: 'Backend' }, origen: { tipo: 'sesion', nombre: 'Front' }, creado: 5 },
      { id: 'corto', estado: 'pendiente', destino: { pane_id: 'w1:p1' } },
      { id: 'b'.repeat(32), estado: 'pendiente', destino: {} },
      { id: 'c'.repeat(32), texto: 'x', estado: 'entregado', disparo: { tipo: 'pipeline_termina', mr: '7:1' },
        cuando_texto: 'al terminar !1', vence: null, destino: { pane_id: 'w1:p1', nombre: '' }, origen: { tipo: 'ando' } },
    ] })
    expect(items.map((d) => d.id)).toEqual(['a'.repeat(32), 'c'.repeat(32)])
    expect(items[0]).toMatchObject({ texto: 'Hola', cuando_texto: '15:30', vence: 1700000000, origen: 'Front' })
    expect(items[1]).toMatchObject({ vence: null, origen: 'ando', destino: { pane_id: 'w1:p1', nombre: 'w1:p1' } })
    expect(normalizeDespertadores(null)).toEqual([])
  })
})

describe('httpDespertadoresApi', () => {
  it('programa con POST y cancela con DELETE', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ items: [] }))
    vi.stubGlobal('fetch', fetch)
    await httpDespertadoresApi.crear('w1:p1', 'Retomá', { tipo: 'en', minutos: 30 })
    expect(fetch.mock.calls[0][0]).toBe('/api/despertadores')
    expect(fetch.mock.calls[0][1].method).toBe('POST')
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ pane_id: 'w1:p1', texto: 'Retomá', disparo: { tipo: 'en', minutos: 30 } })

    await httpDespertadoresApi.cancelar('a'.repeat(32))
    expect(fetch.mock.calls[1][0]).toBe(`/api/despertadores/${'a'.repeat(32)}`)
    expect(fetch.mock.calls[1][1].method).toBe('DELETE')
  })

  it('el error del servidor llega con su texto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({ detail: 'Esa sesión ya no está abierta' }), headers: new Headers() }))
    await expect(httpDespertadoresApi.crear('w1:p1', 'x', { tipo: 'en', minutos: 15 })).rejects.toMatchObject({ detail: 'Esa sesión ya no está abierta' })
  })
})
