import { afterEach, describe, expect, it, vi } from 'vitest'
import { commitear, getIndice, getIndiceArchivo, getMensaje, normalizeIndice, pedirMensaje, preparar, sacar } from './indiceApi'

afterEach(() => vi.unstubAllGlobals())

const cuerpo = (f: ReturnType<typeof vi.fn>) => JSON.parse(String((f.mock.calls[0] as unknown[] as [string, RequestInit])[1].body))

function fetchCon(datos: unknown, status = 200) {
  const f = vi.fn(async (_u: string, _i?: RequestInit) => new Response(JSON.stringify(datos), { status, headers: { 'Content-Type': 'application/json' } }))
  vi.stubGlobal('fetch', f)
  return f
}

describe('normalizeIndice', () => {
  it('normaliza y descarta basura', () => {
    const e = normalizeIndice({
      repo: true, rama: 'feature/x', head: 'abc1234', protegida: false, bloqueo: '', en_curso: '', firma: 'f1', tiene_precommit: true,
      staged: [{ path: 'a.ts', estado: 'M', adds: 2, dels: 1 }, { estado: 'M' }],
      unstaged: [{ path: 'b.ts', estado: 'M', binario: true, solo_lectura: true }],
      nuevos: 'no',
    })
    expect(e.staged).toEqual([{ path: 'a.ts', estado: 'M', adds: 2, dels: 1, binario: false, solo_lectura: false }])
    expect(e.unstaged[0]).toMatchObject({ binario: true, solo_lectura: true })
    expect(e.nuevos).toEqual([])
    expect(e).toMatchObject({ repo: true, rama: 'feature/x', firma: 'f1', tiene_precommit: true, protegida: false })
  })

  it('no repo', () => {
    expect(normalizeIndice(null)).toMatchObject({ repo: false, staged: [] })
  })
})

describe('rutas', () => {
  it('lee el índice y un archivo por lado', async () => {
    const f = fetchCon({ path: 'a b.ts', lado: 'unstaged', por_hunk: true, nuevo: false, truncado: false, firma: 'f',
      hunks: [{ id: 'abcdefabcdef', encabezado: '@@ -1 +1 @@', lineas: ['-a', '+b', 3], adds: 1, dels: 1 }, { id: 9 }] })
    const a = await getIndiceArchivo('w1:p1', 'a b.ts', 'unstaged')
    expect(String(f.mock.calls[0][0])).toContain('/api/sesiones/w1%3Ap1/cambios/indice/archivo?path=a+b.ts&lado=unstaged')
    expect(a.hunks).toEqual([{ id: 'abcdefabcdef', encabezado: '@@ -1 +1 @@', lineas: ['-a', '+b'], adds: 1, dels: 1 }])
    expect(a.por_hunk).toBe(true)
    fetchCon({ repo: true, firma: 'f' })
    expect((await getIndice('s')).firma).toBe('f')
  })

  it('preparar, sacar y commitear mandan la firma', async () => {
    let f = fetchCon({ ok: true })
    await preparar('s', 'f1', [{ path: 'a.ts', hunks: ['abcdefabcdef'] }])
    expect(String(f.mock.calls[0][0])).toContain('/cambios/stage')
    expect(cuerpo(f)).toEqual({ firma: 'f1', items: [{ path: 'a.ts', hunks: ['abcdefabcdef'] }] })
    f = fetchCon({ ok: true })
    await sacar('s', 'f1', [{ path: 'a.ts' }])
    expect(String(f.mock.calls[0][0])).toContain('/cambios/unstage')
    f = fetchCon({ sha: 'abc', titulo: 'feat: x', rama: 'main' })
    const r = await commitear('s', 'f1', 'feat: x', 'main')
    expect(r).toEqual({ sha: 'abc', titulo: 'feat: x', rama: 'main' })
    expect(cuerpo(f)).toEqual({ firma: 'f1', mensaje: 'feat: x', confirmo_rama: 'main' })
  })

  it('un 409 trae el detalle del servidor', async () => {
    fetchCon({ detail: 'La sesión siguió trabajando: actualizá' }, 409)
    await expect(preparar('s', 'f', [{ path: 'a' }])).rejects.toMatchObject({ status: 409, detail: 'La sesión siguió trabajando: actualizá' })
  })

  it('mensaje: borrador y propuesta; pedir manda el id', async () => {
    fetchCon({ borrador: 'feat: actualiza a', propuesta: null })
    expect(await getMensaje('s')).toEqual({ borrador: 'feat: actualiza a', propuesta: '' })
    const f = fetchCon({ ok: true })
    await pedirMensaje('s', 'pc-12345678')
    expect(cuerpo(f)).toEqual({ id: 'pc-12345678' })
  })
})
