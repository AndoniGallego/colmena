import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './types'
import { atras, cambiarPestana, getEstado, getPestanas, navegar, nuevaPestana, recargar } from './navegadorApi'

const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

describe('navegadorApi', () => {
  it('estado prendido y apagado', async () => {
    const f = vi.fn().mockResolvedValue(resp({ estado: 'apagado', puerto: 9333, ayuda: 'Arrancalo' }))
    expect(await getEstado(f as unknown as typeof fetch)).toEqual({ estado: 'apagado', ayuda: 'Arrancalo' })
    expect(f.mock.calls[0][0]).toBe('/api/navegador/estado')
    f.mockResolvedValue(resp({ estado: 'prendido' }))
    expect((await getEstado(f as unknown as typeof fetch)).estado).toBe('prendido')
    f.mockResolvedValue(resp({ estado: 'raro' }))
    expect((await getEstado(f as unknown as typeof fetch)).estado).toBe('apagado')
  })

  it('pestañas normalizadas', async () => {
    const f = vi.fn().mockResolvedValue(resp({ pestanas: [{ id: 'A', titulo: 'T', url: 'http://x/' }, { titulo: 'sin id' }, 5] }))
    expect(await getPestanas(f as unknown as typeof fetch)).toEqual([{ id: 'A', titulo: 'T', url: 'http://x/' }])
  })

  it('las acciones mandan el token de la ventana y el cuerpo justo', async () => {
    const f = vi.fn().mockResolvedValue(resp({ ok: true }))
    const ff = f as unknown as typeof fetch
    await navegar('A', 'http://localhost:8080/', 'tok', ff)
    await atras('A', 'tok', ff)
    await recargar('A', 'tok', ff)
    await cambiarPestana('B', 'tok', ff)
    expect(f.mock.calls.map((c) => c[0])).toEqual([
      '/api/navegador/navegar', '/api/navegador/atras', '/api/navegador/recargar', '/api/navegador/pestana',
    ])
    const init = f.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ pestana: 'A', url: 'http://localhost:8080/' })
    expect((init.headers as Record<string, string>)['X-Orq-Escritura']).toBe('tok')
    expect(JSON.parse(String((f.mock.calls[3][1] as RequestInit).body))).toEqual({ pestana: 'B' })
  })

  it('pestaña nueva manda solo la URL con el token y devuelve el id', async () => {
    const f = vi.fn().mockResolvedValue(resp({ ok: true, pestana: 'NEW001' }))
    expect(await nuevaPestana('http://localhost:8080/', 'tok', f as unknown as typeof fetch)).toBe('NEW001')
    expect(f.mock.calls[0][0]).toBe('/api/navegador/nueva')
    const init = f.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ url: 'http://localhost:8080/' })
    expect((init.headers as Record<string, string>)['X-Orq-Escritura']).toBe('tok')
    f.mockResolvedValue(resp({ ok: true }))
    expect(await nuevaPestana('http://localhost:8080/', 'tok', f as unknown as typeof fetch)).toBe('')
  })

  it('un 401 de la ventana es ApiError sin cerrar la sesión de la app', async () => {
    const f = vi.fn().mockResolvedValue(resp({ detail: 'abrí la escritura de nuevo' }, 401))
    await expect(recargar('A', 'tok', f as unknown as typeof fetch)).rejects.toMatchObject({ status: 401 })
    await expect(recargar('A', 'tok', f as unknown as typeof fetch)).rejects.toBeInstanceOf(ApiError)
  })
})
