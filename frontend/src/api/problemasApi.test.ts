import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpProblemasApi, normalizeProblemas } from './problemasApi'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, headers: new Headers() })

afterEach(() => vi.unstubAllGlobals())

describe('normalizeProblemas', () => {
  it('se queda con los de id hex y tipo conocido, y recorta el texto', () => {
    const items = normalizeProblemas({ items: [
      { id: 'a'.repeat(32), sesion_id: 'w1:p1', nombre: 'Back', tipo: 'credencial', detalle: '<b>401</b>', ts: 5, ultimo: 9, repeticiones: 3, visto: false },
      { id: 'corto', tipo: 'otro' },
      { id: 'b'.repeat(32), tipo: 'inventado' },
    ] })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ sesion_id: 'w1:p1', nombre: 'Back', detalle: '<b>401</b>', repeticiones: 3, visto: false })
    expect(normalizeProblemas(null)).toEqual([])
  })
})

describe('httpProblemasApi', () => {
  it('lista, marca visto, borra y limpia con las rutas de la API', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ items: [] }))
    vi.stubGlobal('fetch', fetch)
    await httpProblemasApi.listar()
    expect(fetch.mock.calls[0][0]).toBe('/api/problemas')
    await httpProblemasApi.visto('a'.repeat(32))
    expect(fetch.mock.calls[1][0]).toBe(`/api/problemas/${'a'.repeat(32)}/visto`)
    expect(fetch.mock.calls[1][1].method).toBe('POST')
    await httpProblemasApi.vistos()
    expect(fetch.mock.calls[2][0]).toBe('/api/problemas/vistos')
    await httpProblemasApi.borrar('a'.repeat(32))
    expect(fetch.mock.calls[3][1].method).toBe('DELETE')
    await httpProblemasApi.limpiar()
    expect(fetch.mock.calls[4][0]).toBe('/api/problemas/limpiar')
  })

  it('vistos y limpiar pueden limitarse a una sesión', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({}))
    vi.stubGlobal('fetch', fetch)
    await httpProblemasApi.vistos('w1:p1')
    expect(fetch.mock.calls[0][0]).toBe('/api/problemas/vistos?sesion=w1%3Ap1')
    await httpProblemasApi.limpiar('w1:p1')
    expect(fetch.mock.calls[1][0]).toBe('/api/problemas/limpiar?sesion=w1%3Ap1')
  })
})
