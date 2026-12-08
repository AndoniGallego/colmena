import { describe, expect, it, vi } from 'vitest'
import { getAtajosPc, normalizarEstadoAtajosPc, postCambiarAtajoPc } from './atajosPcApi'

const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
const FILAS = [
  { accion: 'notas', atajo: 'Ctrl+Alt+N', defecto: 'Ctrl+Alt+N', ocupado: false },
  { accion: 'notch', atajo: 'Ctrl+Alt+M', defecto: 'Ctrl+Alt+M', ocupado: false },
  { accion: 'colmena', atajo: 'Ctrl+Alt+C', defecto: 'Ctrl+Alt+C', ocupado: true },
  { accion: 'guia', atajo: 'Ctrl+Alt+G', defecto: 'Ctrl+Alt+G', ocupado: false },
]

describe('normalizarEstadoAtajosPc', () => {
  it('deja las cuatro filas en orden', () => {
    expect(normalizarEstadoAtajosPc({ conectada: true, atajos: FILAS })).toEqual({ conectada: true, atajos: FILAS })
  })
  it('sin informe o con filas raras: atajos null', () => {
    expect(normalizarEstadoAtajosPc({ conectada: false, atajos: null })).toEqual({ conectada: false, atajos: null })
    expect(normalizarEstadoAtajosPc({ conectada: true, atajos: FILAS.slice(0, 3) }).atajos).toBeNull()
    expect(normalizarEstadoAtajosPc({ conectada: true, atajos: [...FILAS.slice(0, 3), { accion: 'x' }] }).atajos).toBeNull()
    expect(normalizarEstadoAtajosPc({ conectada: true, atajos: [FILAS[1], FILAS[0], FILAS[2], FILAS[3]] }).atajos).toBeNull()
  })
  it('basura: desconectada y sin informe', () => {
    expect(normalizarEstadoAtajosPc(5)).toEqual({ conectada: false, atajos: null })
    expect(normalizarEstadoAtajosPc(null)).toEqual({ conectada: false, atajos: null })
  })
})

describe('atajosPcApi', () => {
  it('lee el estado', async () => {
    const f = vi.fn().mockResolvedValue(resp({ conectada: true, atajos: FILAS }))
    expect((await getAtajosPc(f as unknown as typeof fetch)).atajos).toHaveLength(4)
    expect(f.mock.calls[0][0]).toBe('/api/atajos-pc')
  })
  it('el cambio manda accion y atajo y devuelve la respuesta', async () => {
    const f = vi.fn().mockResolvedValue(resp({ codigo: 'ok' }))
    expect(await postCambiarAtajoPc('notas', 'Ctrl+Alt+K', f as unknown as typeof fetch)).toEqual({ codigo: 'ok' })
    expect(f.mock.calls[0][0]).toBe('/api/atajos-pc/cambiar')
    expect(f.mock.calls[0][1].method).toBe('POST')
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ accion: 'notas', atajo: 'Ctrl+Alt+K' })
  })
  it('conserva activo y otra', async () => {
    const f = vi.fn().mockResolvedValue(resp({ codigo: 'duplicado', otra: 'guia' }))
    expect(await postCambiarAtajoPc('notas', 'Ctrl+Alt+G', f as unknown as typeof fetch)).toEqual({ codigo: 'duplicado', otra: 'guia' })
    f.mockResolvedValue(resp({ codigo: 'ocupado', activo: 'Ctrl+Alt+N' }))
    expect(await postCambiarAtajoPc('notas', 'Ctrl+Alt+K', f as unknown as typeof fetch)).toEqual({ codigo: 'ocupado', activo: 'Ctrl+Alt+N' })
  })
  it('422 es inválido', async () => {
    const f = vi.fn().mockResolvedValue(resp({ detail: 'x' }, 422))
    expect(await postCambiarAtajoPc('notas', 'Ctrl+K', f as unknown as typeof fetch)).toEqual({ codigo: 'invalido' })
  })
})
