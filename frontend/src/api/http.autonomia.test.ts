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

describe('cambiarAutonomia', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sube a auto con el pin', async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { ok: true, nivel: 'auto' }))
    vi.stubGlobal('fetch', f)
    await createHttpApi(vi.fn()).cambiarAutonomia('abc 1', 'auto', '43215678')
    expect(f).toHaveBeenCalledWith(
      '/api/sesiones/abc%201/autonomia',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ nivel: 'auto', pin: '43215678' }) }),
    )
  })

  it('bajar no manda pin', async () => {
    const f = vi.fn().mockResolvedValue(respuesta(200, { ok: true, nivel: 'default' }))
    vi.stubGlobal('fetch', f)
    await createHttpApi(vi.fn()).cambiarAutonomia('a', 'default')
    expect(f).toHaveBeenCalledWith('/api/sesiones/a/autonomia', expect.objectContaining({ body: JSON.stringify({ nivel: 'default' }) }))
  })

  it('un 403 de PIN no desloguea', async () => {
    const onUnauthorized = vi.fn()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta(403, { detail: 'PIN incorrecto' })))
    await expect(createHttpApi(onUnauthorized).cambiarAutonomia('a', 'auto', '0')).rejects.toBeInstanceOf(ApiError)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('un 409 llega con el motivo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respuesta(409, { detail: 'Esperá a que termine' })))
    await expect(createHttpApi(vi.fn()).cambiarAutonomia('a', 'default')).rejects.toMatchObject({ status: 409, detail: 'Esperá a que termine' })
  })
})
