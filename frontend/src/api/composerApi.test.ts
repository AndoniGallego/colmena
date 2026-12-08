import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './types'
import { buscarArchivos, comandosCorridos, correrComandoLibre, listarComandos } from './composerApi'

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

describe('composerApi', () => {
  it('buscarArchivos pide la carpeta del pane y descarta basura', async () => {
    const f = vi.fn().mockResolvedValue(json({ archivos: ['src/app.py', 3, '', 'a.md'], recortado: true }))
    const out = await buscarArchivos('w1:p1', 'ap', f as unknown as typeof fetch)
    expect(out).toEqual({ archivos: ['src/app.py', 'a.md'], recortado: true })
    expect(f.mock.calls[0][0]).toBe('/api/sesiones/archivos?pane_id=w1%3Ap1&q=ap')
  })

  it('correrComandoLibre manda el token de escritura y el comando sin el !', async () => {
    const f = vi.fn().mockResolvedValue(json({ ok: true, comando: 'ls', cwd: '/x' }))
    await correrComandoLibre({ id: 'abcdefgh1', pane_id: 'w1:p1', comando: 'ls' }, 'tok', f as unknown as typeof fetch)
    const [url, init] = f.mock.calls[0]
    expect(url).toBe('/api/terminales/sesion-comando')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ id: 'abcdefgh1', pane_id: 'w1:p1', comando: 'ls' })
    expect(init.headers['X-Orq-Escritura']).toBe('tok')
  })

  it('un error del servidor llega como ApiError con su detalle', async () => {
    const f = vi.fn().mockResolvedValue(json({ detail: 'abrí la escritura de nuevo' }, 401))
    await expect(correrComandoLibre({ id: 'abcdefgh1', pane_id: 'w1:p1', comando: 'ls' }, 'x', f as unknown as typeof fetch)).rejects.toBeInstanceOf(ApiError)
  })

  it('listarComandos pide los de la sesión y descarta lo que no tiene forma', async () => {
    const f = vi.fn().mockResolvedValue(
      json({
        comandos: [
          { nombre: 'deploy', descripcion: 'Despliega', origen: 'usuario' },
          { nombre: 'x', descripcion: 5, origen: 'plugin' },
          { nombre: '', descripcion: 'sin nombre', origen: 'usuario' },
          { nombre: 'raro', descripcion: '', origen: 'otro' },
          'basura',
        ],
        recortado: true,
      }),
    )
    const out = await listarComandos('w1:p1', f as unknown as typeof fetch)
    expect(out).toEqual([
      { nombre: 'deploy', descripcion: 'Despliega', origen: 'usuario' },
      { nombre: 'x', descripcion: '', origen: 'plugin' },
    ])
    expect(f.mock.calls[0][0]).toBe('/api/sesiones/comandos?pane_id=w1%3Ap1')
  })

  it('comandosCorridos devuelve solo textos, con tope', async () => {
    const f = vi.fn().mockResolvedValue(json({ comandos: ['ls', 3, '', 'git status', ...Array.from({ length: 20 }, (_, i) => `c${i}`)] }))
    const out = await comandosCorridos('w1:p1', f as unknown as typeof fetch)
    expect(out.slice(0, 2)).toEqual(['ls', 'git status'])
    expect(out).toHaveLength(10)
    expect(f.mock.calls[0][0]).toBe('/api/sesiones/comandos-corridos?pane_id=w1%3Ap1')
  })

  describe('timeout', () => {
    const colgado = () =>
      vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_res, rej) => {
        init.signal?.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')))
      }))
    const casos: [string, (f: typeof fetch) => Promise<unknown>][] = [
      ['buscarArchivos', (f) => buscarArchivos('w1:p1', 'a', f)],
      ['listarComandos', (f) => listarComandos('w1:p1', f)],
      ['comandosCorridos', (f) => comandosCorridos('w1:p1', f)],
    ]
    for (const [nombre, llamar] of casos) {
      it(`${nombre} se corta a los 5 s si el servidor no contesta`, async () => {
        vi.useFakeTimers()
        try {
          const p = llamar(colgado() as unknown as typeof fetch)
          const visto = expect(p).rejects.toBeInstanceOf(ApiError)
          await vi.advanceTimersByTimeAsync(5100)
          await visto
        } finally {
          vi.useRealTimers()
        }
      })
    }
  })
})
