import { describe, expect, it, vi } from 'vitest'
import {
  abrirNavegadorPc,
  atenderOrdenNavegador,
  escucharFrenarNavegador,
  navegadorPcDisponible,
  normalizarOrdenNavegador,
  type OrdenNavegador,
} from './navegadorPcPuente'
import { ErrorUsuario } from './errores'

const ID = 'a'.repeat(16)
const TOKEN = 'b'.repeat(32)
const orden = (op: OrdenNavegador['op'], args: Record<string, unknown> = {}): OrdenNavegador => ({ id: ID, token: TOKEN, op, args, sesion: 'Tienda' })
const deps = (invoke: (c: string, a?: Record<string, unknown>) => Promise<unknown>) => ({ invoke: vi.fn(invoke), post: vi.fn().mockResolvedValue(undefined) })
const resultado = (d: { post: ReturnType<typeof vi.fn> }) => (d.post.mock.calls[0][1] as { resultado: unknown }).resultado

describe('normalizarOrdenNavegador', () => {
  it('normaliza solo ops conocidas e ids válidos', () => {
    expect(normalizarOrdenNavegador({ id: ID, token: TOKEN, op: 'leer', args: {}, sesion: 'Tienda' })?.op).toBe('leer')
    expect(normalizarOrdenNavegador({ id: 'x', token: TOKEN, op: 'leer' })).toBeNull()
    expect(normalizarOrdenNavegador({ id: ID, token: TOKEN, op: 'evaluar' })).toBeNull()
    expect(normalizarOrdenNavegador({ id: ID, token: TOKEN, op: 'toString' })).toBeNull()
    expect(normalizarOrdenNavegador(null)).toBeNull()
    expect(normalizarOrdenNavegador({ id: ID, token: TOKEN, op: 'estado', args: [] })?.args).toEqual({})
  })
})

describe('atenderOrdenNavegador', () => {
  it('invoca navegador_op y responde con id y token', async () => {
    const d = deps(async () => ({ url: 'http://localhost/', titulo: '' }))
    await atenderOrdenNavegador(orden('clic', { x: 1, y: 2 }), 'dev1', d)
    expect(d.invoke).toHaveBeenCalledWith('navegador_op', { op: 'clic', args: { x: 1, y: 2 }, sesion: 'Tienda' })
    expect(d.post).toHaveBeenCalledWith('/api/navegador/respuesta', { id: ID, device: 'dev1', token: TOKEN, resultado: { url: 'http://localhost/', titulo: '' } })
  })
  it('un error de la PC viaja como código conocido o fallo_pc', async () => {
    let d = deps(async () => Promise.reject('frenado'))
    await atenderOrdenNavegador(orden('atras'), 'dev1', d)
    expect(resultado(d)).toEqual({ error: 'frenado' })
    d = deps(async () => Promise.reject('raro'))
    await atenderOrdenNavegador(orden('atras'), 'dev1', d)
    expect(resultado(d)).toEqual({ error: 'fallo_pc' })
  })
  it('un error que la PC devuelve con la URL conserva url y titulo', async () => {
    const d = deps(async () => ({ error: 'no_local', url: 'https://x/', titulo: 'X' }))
    await atenderOrdenNavegador(orden('clic', { n: 1 }), 'dev1', d)
    expect(resultado(d)).toEqual({ error: 'no_local', url: 'https://x/', titulo: 'X' })
    const d2 = deps(async () => ({ error: 'evaluar', url: 'https://x/' }))
    await atenderOrdenNavegador(orden('clic', { n: 1 }), 'dev1', d2)
    expect(resultado(d2)).toEqual({ error: 'fallo_pc', url: 'https://x/' })
  })
  it('si el post falla no revienta', async () => {
    const d = { invoke: vi.fn().mockResolvedValue({ url: '', titulo: '' }), post: vi.fn().mockRejectedValue(new Error('x')) }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(atenderOrdenNavegador(orden('estado'), 'dev1', d)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

describe('escucharFrenarNavegador', () => {
  it('frenar en la PC avisa al backend', async () => {
    let cb: (() => void) | undefined
    const listen = vi.fn(async (_e: string, f: () => void) => { cb = f })
    const post = vi.fn().mockResolvedValue(undefined)
    expect(await escucharFrenarNavegador('dev1', { listen, post })).toBe(true)
    expect(listen.mock.calls[0][0]).toBe('navegador-frenar')
    cb!()
    expect(post).toHaveBeenCalledWith('/api/navegador/frenar', { device: 'dev1' })
  })
  it('sin listen devuelve false', async () => {
    expect(await escucharFrenarNavegador('dev1', { post: vi.fn() })).toBe(false)
  })
})

describe('abrir el Navegador', () => {
  it('abrir solo en la app', async () => {
    const w = {} as Window
    expect(navegadorPcDisponible(w)).toBe(false)
    await expect(abrirNavegadorPc(w)).rejects.toBeInstanceOf(ErrorUsuario)
  })
  it('en la app invoca navegador_abrir', async () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const w = { __TAURI__: { core: { invoke } } } as unknown as Window
    expect(navegadorPcDisponible(w)).toBe(true)
    await abrirNavegadorPc(w)
    expect(invoke).toHaveBeenCalledWith('navegador_abrir', { url: null })
  })
  it('un rechazo de la app llega como ErrorUsuario', async () => {
    const w = { __TAURI__: { core: { invoke: vi.fn().mockRejectedValue('no se pudo') } } } as unknown as Window
    await expect(abrirNavegadorPc(w)).rejects.toThrow('no se pudo')
  })
})
