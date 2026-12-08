import { describe, expect, it, vi } from 'vitest'
import { atenderPedidoAtajosPc, escucharCambiosAtajosPc, informarAtajosPc, normalizarPedidoAtajosPc, type PedidoAtajosPc } from './atajosPcPuente'

const ID = 'abcdefgh'
const TOKEN = 'tok_12345'
const pedido: PedidoAtajosPc = { id: ID, token: TOKEN, accion: 'notas', atajo: 'Ctrl+Alt+K' }
const deps = (invoke: (c: string, a?: Record<string, unknown>) => Promise<unknown>) => ({ invoke: vi.fn(invoke), post: vi.fn().mockResolvedValue(undefined) })
const FILAS = [{ accion: 'notas', atajo: 'Ctrl+Alt+K', defecto: 'Ctrl+Alt+N', ocupado: false }]

describe('normalizarPedidoAtajosPc', () => {
  it('normaliza y descarta pedidos raros', () => {
    expect(normalizarPedidoAtajosPc({ id: ID, token: TOKEN, accion: 'notas', atajo: 'Ctrl+Alt+K' })).toEqual(pedido)
    expect(normalizarPedidoAtajosPc({ id: 'abc', token: TOKEN, accion: 'notas', atajo: 'x' })).toBeNull()
    expect(normalizarPedidoAtajosPc({ id: ID, token: TOKEN, accion: 'buscador', atajo: 'x' })).toBeNull()
    expect(normalizarPedidoAtajosPc({ id: ID, token: TOKEN, accion: 'toString', atajo: 'x' })).toBeNull()
    expect(normalizarPedidoAtajosPc({ id: ID, token: TOKEN, accion: 'notas', atajo: 'x'.repeat(41) })).toBeNull()
    expect(normalizarPedidoAtajosPc(null)).toBeNull()
  })
})

describe('atenderPedidoAtajosPc', () => {
  it('atiende: invoca y responde con el token', async () => {
    const r = { codigo: 'ok', activo: 'Ctrl+Alt+K', atajos: FILAS }
    const d = deps(async () => r)
    await atenderPedidoAtajosPc(pedido, 'dev-1', d)
    expect(d.invoke).toHaveBeenCalledWith('atajos_pc_cambiar', { accion: 'notas', atajo: 'Ctrl+Alt+K' })
    expect(d.post).toHaveBeenCalledWith('/api/atajos-pc/respuesta', { id: ID, device: 'dev-1', token: TOKEN, resultado: r })
  })
  it('si Rust falla responde fallo_pc', async () => {
    const d = deps(async () => Promise.reject('no permitido'))
    await atenderPedidoAtajosPc(pedido, 'dev-1', d)
    expect(d.post).toHaveBeenCalledWith('/api/atajos-pc/respuesta', { id: ID, device: 'dev-1', token: TOKEN, resultado: { codigo: 'fallo_pc' } })
  })
  it('si el post falla no revienta', async () => {
    const d = { invoke: vi.fn().mockResolvedValue({}), post: vi.fn().mockRejectedValue(new Error('x')) }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(atenderPedidoAtajosPc(pedido, 'dev-1', d)).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

describe('informarAtajosPc', () => {
  it('informa lo que dice Rust', async () => {
    const d = deps(async () => FILAS)
    await informarAtajosPc('dev-1', d)
    expect(d.invoke).toHaveBeenCalledWith('atajos_pc_informe')
    expect(d.post).toHaveBeenCalledWith('/api/atajos-pc/informe', { device: 'dev-1', atajos: FILAS })
  })
  it('un error solo va a la consola', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const d = deps(async () => Promise.reject('x'))
    await expect(informarAtajosPc('dev-1', d)).resolves.toBeUndefined()
    expect(d.post).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('escucharCambiosAtajosPc', () => {
  it('al cambiar en la PC vuelve a informar', async () => {
    let cb: (() => void) | undefined
    const listen = vi.fn(async (_e: string, f: () => void) => { cb = f })
    const d = deps(async () => FILAS)
    expect(await escucharCambiosAtajosPc('dev-1', { ...d, listen })).toBe(true)
    expect(listen.mock.calls[0][0]).toBe('atajos-cambiaron')
    cb!()
    await vi.waitFor(() => expect(d.post).toHaveBeenCalledWith('/api/atajos-pc/informe', { device: 'dev-1', atajos: FILAS }))
  })
  it('sin listen devuelve false', async () => {
    expect(await escucharCambiosAtajosPc('dev-1', deps(async () => FILAS))).toBe(false)
  })
})
