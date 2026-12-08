import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttpApi } from './http'

const respuesta = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  statusText: '',
  headers: new Headers(),
  clone() {
    return this
  },
  async json() {
    return body
  },
})

describe('desplegadas', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('setDesplegadas hace PUT con la lista', async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { ok: true }))
    vi.stubGlobal('fetch', f)
    await createHttpApi(vi.fn()).setDesplegadas(['s1'])
    expect(f).toHaveBeenCalledWith(
      '/api/tablero/desplegadas',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ desplegadas: ['s1'] }) }),
    )
  })

  it('getOrdenTablero deja solo strings y sin el campo da []', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(respuesta(200, { orden: [], pestanas: {}, desplegadas: ['a', 3] })))
    expect((await createHttpApi(vi.fn()).getOrdenTablero()).desplegadas).toEqual(['a'])
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(respuesta(200, { orden: [], pestanas: {} })))
    expect((await createHttpApi(vi.fn()).getOrdenTablero()).desplegadas).toEqual([])
  })
})
