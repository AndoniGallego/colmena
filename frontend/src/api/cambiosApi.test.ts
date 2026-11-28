import { afterEach, describe, expect, it, vi } from 'vitest'
import { getArchivo, getCambios, getFirma, getPendientes, normalizeCambios, putBase, putPendientes } from './cambiosApi'
import { ApiError } from './types'
import real from './fixtures/cambios-real.json'

afterEach(() => vi.unstubAllGlobals())

describe('normalizeCambios', () => {
  it('normaliza y descarta basura', () => {
    const c = normalizeCambios({
      repo: true, rama: 'feature/x', head: 'abc1234', base: 'main', base_auto: true, base_automatica: 'main', alcance: 'todo', firma: 'f1',
      aviso: 'ojo', commits_total: 3, sin_guardar: 1, archivos_total: 1500, sin_seguimiento_total: 2,
      base_candidatas: [{ nombre: 'main', ref: 'refs/heads/main', propios: 3 }, { nombre: 7 }],
      commits: [{ sha: 'abc', titulo: 't' }, { sha: 5 }],
      archivos: [
        { path: 'a.txt', estado: 'M', adds: 2, dels: 1, binario: false, generado: true },
        { path: 'n.txt', estado: 'R', adds: 0, dels: 0, viejo: 'v.txt' },
        { path: 'sub', estado: 'S', submodulo: 'de abc a def' },
        { estado: 'M' },
      ],
    })
    expect(c.repo).toBe(true)
    expect(c.rama).toBe('feature/x')
    expect(c.commits).toEqual([{ sha: 'abc', titulo: 't' }])
    expect(c.archivos).toHaveLength(3)
    expect(c.archivos[0]).toMatchObject({ path: 'a.txt', estado: 'M', adds: 2, dels: 1, generado: true })
    expect(c.archivos[1].viejo).toBe('v.txt')
    expect(c.archivos[2].submodulo).toBe('de abc a def')
    expect(c).toMatchObject({ head: 'abc1234', base_auto: true, base_automatica: 'main', alcance: 'todo', firma: 'f1', aviso: 'ojo', archivos_total: 1500 })
    expect(c.base_candidatas).toEqual([{ nombre: 'main', ref: 'refs/heads/main', propios: 3 }])
  })

  it('la respuesta real del back (fixture verificado por el back) conserva base manual y automática', () => {
    const c = normalizeCambios(real)
    expect(c).toMatchObject({ base: 'main', base_auto: false, base_automatica: 'develop' })
    expect(c.base_candidatas.map((b) => b.nombre)).toEqual(['develop', 'main'])
  })

  it('base_auto que no es booleano cuenta como automática', () => {
    expect(normalizeCambios({ repo: true }).base_auto).toBe(true)
  })

  it('no repo', () => {
    expect(normalizeCambios({ repo: false }).repo).toBe(false)
    expect(normalizeCambios(null).archivos).toEqual([])
  })
})

describe('getCambios', () => {
  it('pide la ruta de la sesión y refresca a pedido', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ repo: true, archivos: [] }) })
    vi.stubGlobal('fetch', f)
    await getCambios('abc 1', { refrescar: true })
    expect(f.mock.calls[0][0]).toBe('/api/sesiones/abc%201/cambios?refrescar=1')
    await getCambios('abc')
    expect(f.mock.calls[1][0]).toBe('/api/sesiones/abc/cambios')
    await getCambios('abc', { alcance: 'commit:abc', base: 'origin/main' })
    expect(f.mock.calls[2][0]).toBe('/api/sesiones/abc/cambios?alcance=commit%3Aabc&base=origin%2Fmain')
  })

  it('devuelve el detalle del error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, headers: new Headers(), json: async () => ({ detail: 'No permitida' }) }))
    await expect(getCambios('a')).rejects.toMatchObject({ status: 403, detail: 'No permitida' })
    await expect(getCambios('a')).rejects.toBeInstanceOf(ApiError)
  })
})

describe('pedidos de Cambios v2', () => {
  it('archivo, firma, base y pendientes', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ path: 'a b', diff: '@@', truncado: true, head: 'abc', firma: 'x', comentarios: [{ id: 'c1' }], op: 'opopopop' }) })
    vi.stubGlobal('fetch', f)
    expect(await getArchivo('s', 'a b', { alcance: 'sin_commitear' })).toEqual({ path: 'a b', diff: '@@', truncado: true, head: 'abc' })
    expect(f.mock.calls[0][0]).toBe('/api/sesiones/s/cambios/archivo?path=a+b&alcance=sin_commitear')
    expect(await getFirma('s', { base: 'main' })).toBe('x')
    expect(f.mock.calls[1][0]).toBe('/api/sesiones/s/cambios?base=main&solo_firma=1')
    await putBase('s', null)
    expect(f.mock.calls[2][0]).toBe('/api/sesiones/s/cambios/base')
    expect(f.mock.calls[2][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ base: null }) })
    expect(await getPendientes('s')).toEqual({ comentarios: [{ id: 'c1' }], op: 'opopopop' })
    await putPendientes('s', [], '')
    expect(f.mock.calls[4][1]).toMatchObject({ method: 'PUT', body: JSON.stringify({ comentarios: [], op: '' }) })
  })
})
