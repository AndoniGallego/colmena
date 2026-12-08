import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpEngramOrdenApi, normalizePanorama } from './engramOrdenApi'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, headers: new Headers() })
const item = (id: number, extra: Record<string, unknown> = {}) => ({ id, titulo: `Memoria ${id}`, tipo: 'decision', fecha: '2026-11-20', extracto: 'Algo', fijada: false, ...extra })

afterEach(() => vi.unstubAllGlobals())

describe('normalizePanorama', () => {
  it('se queda con las memorias que tienen id y título, y pone ceros si falta algo', () => {
    const p = normalizePanorama({
      total: 40, fijadas: [item(1, { fijada: true }), { id: 'x', titulo: 'Mal' }, { id: 2, titulo: '' }],
      vencidas: [item(3)], vencidas_total: 12, resumenes_viejos: 7, dias: 30, sugeridas: [item(4, { tipo: 'policy' })],
    })
    expect(p.fijadas.map((m) => m.id)).toEqual([1])
    expect(p.fijadas[0].fijada).toBe(true)
    expect(p).toMatchObject({ total: 40, vencidas_total: 12, resumenes_viejos: 7, dias: 30 })
    expect(p.sugeridas[0].tipo).toBe('policy')
    expect(normalizePanorama(null)).toEqual({ total: 0, fijadas: [], vencidas: [], vencidas_total: 0, resumenes_viejos: 0, dias: 30, sugeridas: [] })
  })
})

describe('httpEngramOrdenApi', () => {
  it('lee, busca y escribe por las rutas de memoria/engram', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ ok: true, items: [item(5)] }))
    vi.stubGlobal('fetch', fetch)
    await httpEngramOrdenApi.panorama()
    expect(fetch.mock.calls[0][0]).toBe('/api/memoria/engram')

    expect((await httpEngramOrdenApi.buscar('deploy & celu')).map((m) => m.id)).toEqual([5])
    expect(fetch.mock.calls[1][0]).toBe('/api/memoria/engram/buscar?q=deploy%20%26%20celu')

    await httpEngramOrdenApi.fijar(5, false)
    expect(fetch.mock.calls[2][0]).toBe('/api/memoria/engram/5/fijar')
    expect(fetch.mock.calls[2][1].method).toBe('POST')
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ fijar: false })

    await httpEngramOrdenApi.revisada(5)
    await httpEngramOrdenApi.descartar(5)
    expect(fetch.mock.calls.slice(3).map((c) => c[0])).toEqual(['/api/memoria/engram/5/revisada', '/api/memoria/engram/5/descartar'])
  })

  it('archiva, busca parecidas, arma el borrador y junta con la huella', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ archivados: 3, respaldo: 'engram-20261203-120000.json' }))
      .mockResolvedValueOnce(ok({ nota: 'Claude did it because Gemini failed', grupos: [{ tema: 'Deploy', items: [item(1), item(2)] }, { tema: 'Uno solo', items: [item(3)] }] }))
      .mockResolvedValueOnce(ok({ titulo: 'Junta', contenido: 'Texto', tipo: 'decision', fingerprint: 'f1', nota: 'Lo hizo Claude porque Codex falló' }))
      .mockResolvedValueOnce(ok({ id: 9 }))
    vi.stubGlobal('fetch', fetch)

    expect(await httpEngramOrdenApi.archivar(30)).toEqual({ archivados: 3, respaldo: 'engram-20261203-120000.json' })
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ dias: 30 })

    const parecidas = await httpEngramOrdenApi.parecidas()
    expect(parecidas.grupos.map((g) => g.tema)).toEqual(['Deploy'])
    expect(parecidas.nota).toBe('Claude did it because Gemini failed')

    const b = await httpEngramOrdenApi.borrador([1, 2])
    expect(b).toEqual({ titulo: 'Junta', contenido: 'Texto', tipo: 'decision', fingerprint: 'f1', nota: 'Lo hizo Claude porque Codex falló' })

    expect(await httpEngramOrdenApi.juntar([1, 2], b)).toBe(9)
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({ ids: [1, 2], titulo: 'Junta', contenido: 'Texto', tipo: 'decision', fingerprint: 'f1' })
  })

  it('sin nota en la respuesta, la nota queda vacía', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ grupos: [] })))
    expect(await httpEngramOrdenApi.parecidas()).toEqual({ grupos: [], nota: '' })
  })

  it('un borrador sin huella no sirve para juntar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({ titulo: 'Junta', contenido: 'Texto', tipo: 'decision' })))
    await expect(httpEngramOrdenApi.borrador([1, 2])).rejects.toThrow()
  })
})
