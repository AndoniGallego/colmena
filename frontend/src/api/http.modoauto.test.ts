import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './types'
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

describe('pasarAModoAuto', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('hace POST al sid con el pin', async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { ok: true, modo: 'auto' }))
    vi.stubGlobal('fetch', f)
    await createHttpApi(vi.fn()).pasarAModoAuto('abc 1', '43215678')
    expect(f).toHaveBeenCalledWith(
      '/api/sesiones/abc%201/modo-auto',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ pin: '43215678' }) }),
    )
  })

  it('un 403 de PIN no desloguea', async () => {
    const onUnauthorized = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta(403, { detail: 'PIN incorrecto' })))
    await expect(createHttpApi(onUnauthorized).pasarAModoAuto('a', '0')).rejects.toBeInstanceOf(ApiError)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })
})
