import { describe, expect, it } from 'vitest'
import type { Diario } from '../api/types'
import type { Mr, TipoNecesidad } from '../api/mrsApi'
import { avisosFuentes, estadoHoy, MAX_RENGLONES, renglonesHoy, renglonTocable, urlAbrible, type RenglonHoy } from './notchHoy'

function diario(over: Partial<Diario> = {}): Diario {
  return {
    dia: '2026-12-15',
    generado: '2026-12-15T08:00:00Z',
    estado: 'listo',
    fuentes: { colmena: { estado: 'ok', detalle: '' }, jira: { estado: 'ok', detalle: '' } },
    hoy: [],
    ayer: [],
    hosts: ['x.atlassian.net'],
    redaccion: 'llm',
    aviso: null,
    ...over,
  }
}

function mr(ref: string, necesita: TipoNecesidad[], over: Partial<Mr> = {}): Mr {
  return {
    ref,
    iid: 7,
    titulo: 'Arreglar ' + ref,
    repo_corto: 'ps9',
    pausado: false,
    necesita: necesita.map((tipo) => ({ clave: `${ref}:${tipo}`, tipo, texto: 'CI rojo' })),
    ...over,
  } as Mr
}

const seguir = (id: string) => ({ id, texto: 'seguir ' + id, tipo: 'seguir' as const, ref: 's-' + id })

describe('renglonesHoy', () => {
  it('ordena MR → diario', () => {
    const r = renglonesHoy(diario({ hoy: [seguir('d1')] }), [mr('m1', ['pipeline'])])
    expect(r.map((x) => x.tipo)).toEqual(['mr', 'seguir'])
    expect(r[0]).toMatchObject({ tipo: 'mr', ref: 'm1' })
    expect(r[1]).toMatchObject({ tipo: 'seguir', ref: 's-d1', texto: 'seguir d1' })
  })

  it(`se corta en ${MAX_RENGLONES}`, () => {
    expect(MAX_RENGLONES).toBe(5)
    const r = renglonesHoy(
      diario({ hoy: [seguir('d1'), seguir('d2'), seguir('d3')] }),
      [mr('m1', ['conflicto']), mr('m2', ['review'])],
    )
    expect(r).toHaveLength(5)
    expect(r.map((x) => x.tipo)).toEqual(['mr', 'mr', 'seguir', 'seguir', 'seguir'])
  })

  it('un MR sin necesita, o con una que no es pipeline, conflicto ni review, no entra', () => {
    const r = renglonesHoy(diario(), [mr('m1', []), mr('m2', ['comentario']), mr('m3', ['tope'])])
    expect(r).toEqual([])
  })

  it('un MR pausado no entra', () => {
    expect(renglonesHoy(diario(), [mr('m1', ['pipeline'], { pausado: true })])).toEqual([])
  })

  it('sin diario igual muestra los MRs', () => {
    expect(renglonesHoy(null, [mr('m1', ['review'])]).map((x) => x.tipo)).toEqual(['mr'])
  })
})

describe('estadoHoy', () => {
  it('todas las fuentes en fallo → sin-diario', () => {
    const d = diario({ fuentes: { colmena: { estado: 'fallo', detalle: '' }, jira: { estado: 'fallo', detalle: '' } } })
    expect(estadoHoy(d, renglonesHoy(d, []))).toBe('sin-diario')
  })

  it('una fuente en fallo y renglones → listo, y avisosFuentes la lista', () => {
    const d = diario({ hoy: [seguir('d1')], fuentes: { colmena: { estado: 'ok', detalle: '' }, jira: { estado: 'fallo', detalle: 'x' } } })
    expect(estadoHoy(d, renglonesHoy(d, []))).toBe('listo')
    expect(avisosFuentes(d)).toEqual([{ fuente: 'jira', estado: 'fallo' }])
  })

  it('avisosFuentes lista las que cargan o no están configuradas, no las ok', () => {
    const d = diario({
      fuentes: {
        colmena: { estado: 'ok', detalle: '' },
        engram: { estado: 'cargando', detalle: '' },
        jira: { estado: 'sin_configurar', detalle: '' },
      },
    })
    expect(avisosFuentes(d)).toEqual([
      { fuente: 'engram', estado: 'cargando' },
      { fuente: 'jira', estado: 'sin_configurar' },
    ])
    expect(avisosFuentes(null)).toEqual([])
  })

  it('nada → vacio', () => {
    expect(estadoHoy(diario(), [])).toBe('vacio')
  })

  it('armándose y sin renglones → armando; sin diario todavía, también', () => {
    expect(estadoHoy(diario({ estado: 'armando' }), [])).toBe('armando')
    expect(estadoHoy(null, [])).toBe('armando')
  })

  it('si no se pudo pedir el diario y no hay nada → sin-diario, nunca vacío', () => {
    expect(estadoHoy(null, [], true)).toBe('sin-diario')
  })
})

describe('urlAbrible', () => {
  it('https y host permitido', () => {
    expect(urlAbrible('https://x.atlassian.net/browse/A-1', ['x.atlassian.net'])).toBe(true)
  })

  it('http, otro host o con usuario → no', () => {
    expect(urlAbrible('http://x.atlassian.net/browse/A-1', ['x.atlassian.net'])).toBe(false)
    expect(urlAbrible('https://y.atlassian.net/browse/A-1', ['x.atlassian.net'])).toBe(false)
    expect(urlAbrible('https://user@x.atlassian.net/', ['x.atlassian.net'])).toBe(false)
    expect(urlAbrible('https://x.atlassian.net.evil.com/', ['x.atlassian.net'])).toBe(false)
    expect(urlAbrible('no es una url', ['x.atlassian.net'])).toBe(false)
  })
})

describe('renglonTocable', () => {
  const sids = new Set(['s-d1'])
  const hosts = ['x.atlassian.net']
  const r = (over: Partial<RenglonHoy>): RenglonHoy => ({ id: 'r', tipo: 'sesion', texto: 't', ref: null, ...over })

  it('sesión o seguir: solo con ref de una sesión abierta', () => {
    expect(renglonTocable(r({ tipo: 'seguir', ref: 's-d1' }), hosts, sids)).toBe(true)
    expect(renglonTocable(r({ tipo: 'sesion', ref: 's-d1' }), hosts, sids)).toBe(true)
    expect(renglonTocable(r({ tipo: 'seguir', ref: 'PS9-97' }), hosts, sids)).toBe(false)
    expect(renglonTocable(r({ tipo: 'sesion', ref: null }), hosts, sids)).toBe(false)
  })

  it('ticket: solo con url abrible', () => {
    expect(renglonTocable(r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' }), hosts, sids)).toBe(true)
    expect(renglonTocable(r({ tipo: 'ticket', ref: 'A-1' }), hosts, sids)).toBe(false)
    expect(renglonTocable(r({ tipo: 'ticket', ref: 'A-1', url: 'https://otro.net/A-1' }), hosts, sids)).toBe(false)
  })

  it('un MR siempre', () => {
    expect(renglonTocable(r({ tipo: 'mr', ref: 'm1' }), hosts, sids)).toBe(true)
  })
})
