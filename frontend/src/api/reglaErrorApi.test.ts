import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpReglaErrorApi, normalizePropuesta } from './reglaErrorApi'

afterEach(() => vi.unstubAllGlobals())
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, headers: new Headers() })

describe('reglaErrorApi', () => {
  it('descarta lo que no trae id hex y tipo conocido', () => {
    expect(normalizePropuesta({ id: 'x', tipo: 'regla' })).toBeNull()
    expect(normalizePropuesta({ id: 'a'.repeat(32), tipo: 'otro' })).toBeNull()
    expect(normalizePropuesta({ id: 'a'.repeat(32), tipo: 'gancho', patron: 'rm', tiene_repo: true })).toMatchObject({ tipo: 'gancho', destino: 'kit', tiene_repo: true })
  })

  it('usa las rutas de proponer, aprobar y rechazar', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ id: 'a'.repeat(32), tipo: 'regla', archivo: '/x.md' }))
    vi.stubGlobal('fetch', fetch)
    await httpReglaErrorApi.proponer({ origen: 'traba', sesion_id: 's', nombre: 'n', tipo: 'quieta', detalle: 'd' })
    expect(fetch.mock.calls[0][0]).toBe('/api/regla-error/proponer')
    expect(await httpReglaErrorApi.aprobar('a'.repeat(32), { destino: 'kit', titulo: 't', texto: 'x', patron: '', mensaje: '' })).toBe('/x.md')
    expect(fetch.mock.calls[1][0]).toBe(`/api/regla-error/${'a'.repeat(32)}/aprobar`)
    await httpReglaErrorApi.rechazar('a'.repeat(32))
    expect(fetch.mock.calls[2][0]).toBe(`/api/regla-error/${'a'.repeat(32)}/rechazar`)
  })
})
