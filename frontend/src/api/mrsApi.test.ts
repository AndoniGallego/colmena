import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import { httpMrsApi, normalizeListado, normalizeMr, pipeLabel, refPath } from './mrsApi'

const base = { ref: '101:412', project_id: 101, iid: 412, repo: 'g/r', repo_corto: 'r', titulo: 'feat: x', rama: 'feature/X-1', target: 'develop', rol: 'autor', pipeline: { estado: 'fallo', id: 9, url: 'https://gitlab.com/g/r/-/pipelines/9' }, sha: 'a'.repeat(40), creado: '2026-10-01T09:00:00Z', pausado: true }

describe('refPath', () => {
  it('arma la ruta solo con dos enteros', () => {
    expect(refPath('101:412')).toBe('101/412')
  })
  it.each(['101:4;12', '../1:2', '1:2/../../x', 'a:1', '1:2 ', ''])('rechaza %s', (ref) => {
    expect(() => refPath(ref)).toThrow()
  })
})

describe('normalizeMr', () => {
  it('descarta refs inválidos', () => {
    expect(normalizeMr({ ...base, ref: 'x' })).toBeNull()
  })
  it('limpia estado, urls ajenas y sha', () => {
    const m = normalizeMr({ ...base, pipeline: { estado: 'raro', url: 'javascript:alert(1)' }, url: 'https://evil.com/x', sha: 'zz', rol: 'otro' })!
    expect(m.pipeline).toEqual({ estado: 'sin', id: 0, url: '' })
    expect(m.url).toBe('')
    expect(m.sha).toBe('')
    expect(m.rol).toBe('autor')
    expect(m.aprobaciones).toEqual({ dadas: 0, requeridas: 0, faltan: 0, por: [], yo: false, puedo: false })
  })
  it('conserva lo válido', () => {
    const m = normalizeMr(base)!
    expect(m.pipeline.estado).toBe('fallo')
    expect(m.pipeline.url).toBe(base.pipeline.url)
    expect(m.sha).toBe(base.sha)
    expect(m.creado).toBe('2026-10-01T09:00:00Z')
    expect(m.pausado).toBe(true)
  })
})

describe('vigilancia de pipelines', () => {
  it('listado trae vigilar y vigilados con refs válidas', () => {
    const l = normalizeListado({ items: [], sesiones: {}, vigilar: false, vigilados: ['7:1', 'x'] })
    expect(l.vigilar).toBe(false)
    expect(l.vigilados).toEqual(['7:1'])
    expect(normalizeListado({ items: [], sesiones: {} }).vigilar).toBe(true)
  })

})

describe('normalizeListado y detalle', () => {
  it('filtra sesiones con refs inválidos', () => {
    const l = normalizeListado({ items: [base, { ref: 'nope' }], sesiones: { s1: '101:412', s2: '1:2;rm' } })
    expect(l.items).toHaveLength(1)
    expect(l.sesiones).toEqual({ s1: '101:412' })
    expect(l.disponible).toBe(true)
    expect(l.habilitado).toBe(true)
  })
  it('marca deshabilitado cuando el backend lo apaga', () => {
    expect(normalizeListado({ habilitado: false, items: [], sesiones: {} }).habilitado).toBe(false)
  })
})

describe('httpMrsApi', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('manda el PIN y el sha al mergear, y propaga Retry-After', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ detail: 'Demasiados intentos' }), { status: 429, headers: { 'Retry-After': '60' } }))
    vi.stubGlobal('fetch', fetch)
    await expect(httpMrsApi.mergear('1:2', '1234', 'a'.repeat(40))).rejects.toMatchObject({ status: 429, retryAfter: 60, message: 'Demasiados intentos' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/mrs/1/2/mergear')
    expect(JSON.parse(init.body as string)).toEqual({ pin: '1234', sha: 'a'.repeat(40) })
  })

  it('no llama al servidor con un ref inválido', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(httpMrsApi.cerrar('1:2/../x', '1')).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('POST pausar', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ pausado: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    await httpMrsApi.pausar('7:1', true)
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/mrs/7/1/pausa')
    expect(JSON.parse(init.body as string)).toEqual({ pausar: true })
  })
})


describe('redactar', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('normaliza la nota: ausente es vacía, presente se conserva', async () => {
    const res = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(res({ titulo: 'feat: x', descripcion: 'd' }))
      .mockResolvedValueOnce(res({ titulo: 'feat: x', descripcion: 'd', nota: 'Lo hizo Claude porque Codex falló' })))
    expect((await httpMrsApi.redactar('r', 'b', 'main')).nota).toBe('')
    expect((await httpMrsApi.redactar('r', 'b', 'main')).nota).toBe('Lo hizo Claude porque Codex falló')
  })
})

describe('pedirActualizar', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('hace POST sin contenido a la ruta del MR', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) })
    vi.stubGlobal('fetch', fetchMock)
    await httpMrsApi.pedirActualizar('101:412')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/mrs/101/412/pedir-actualizar')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{}')
  })
})

describe('la bandeja', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('normaliza necesita inválido a []', () => {
    expect(normalizeMr(base)!.necesita).toEqual([])
    expect(normalizeMr({ ...base, necesita: 'x' })!.necesita).toEqual([])
    const m = normalizeMr({ ...base, necesita: [
      { clave: 'pipeline:9', tipo: 'pipeline', texto: 'Falló el pipeline' },
      { clave: 'x', tipo: 'raro', texto: 'y' },
      { clave: '', tipo: 'review', texto: 'z' },
      { clave: 'review:a', tipo: 'review', texto: 42 },
      'nada',
    ] })!
    expect(m.necesita).toEqual([{ clave: 'pipeline:9', tipo: 'pipeline', texto: 'Falló el pipeline' }, { clave: 'review:a', tipo: 'review', texto: '' }])
  })

  it('conserva la firma', () => {
    expect(normalizeMr({ ...base, firma: 'a|1|b' })!.firma).toBe('a|1|b')
    expect(normalizeMr(base)!.firma).toBe('')
  })

  it('descartar y abrir sesión llaman a sus rutas', async () => {
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('abrir-sesion') ? { pedido: 'p-1' } : { ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    await httpMrsApi.descartar('7:1', 'pipeline:9')
    expect(await httpMrsApi.abrirSesion('7:1')).toEqual({ pedido: 'p-1' })
    const calls = (fetch.mock.calls as unknown as [string, RequestInit][]).map(([u, i]) => [u, i.method, i.body])
    expect(calls).toEqual([
      ['/api/mrs/7/1/descartar', 'POST', JSON.stringify({ clave: 'pipeline:9' })],
      ['/api/mrs/7/1/abrir-sesion', 'POST', '{}'],
    ])
  })

  it('abrir sesión sin copia propaga el texto del 409', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'No hay copia local de este repo' }), { status: 409 })))
    await expect(httpMrsApi.abrirSesion('7:1')).rejects.toMatchObject({ status: 409, message: 'No hay copia local de este repo' })
  })
})

describe('pipeLabel', () => {
  afterEach(() => { i18n.global.locale.value = 'es' })
  it('sigue el idioma activo', () => {
    expect(pipeLabel('fallo')).toBe('Pipeline falló')
    i18n.global.locale.value = 'en'
    expect(['ok', 'fallo', 'corriendo', 'cancelado', 'manual', 'sin'].map((e) => pipeLabel(e as never))).toEqual(['Pipeline green', 'Pipeline failed', 'Pipeline running', 'Pipeline canceled', 'Waiting for a manual step', 'No pipeline'])
  })
})
