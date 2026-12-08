import { afterEach, describe, expect, it, vi } from 'vitest'
import { alPerderSesion, pedir, pedirCrudo, request } from './cliente'
import { getUsoLimites } from './usoPlanApi'
import { listarMudanza } from './mudanzaApi'
import { ApiError } from './types'
import { seCorto } from '../lib/errores'
import { isWorking } from '../lib/update'

const resp = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status })

afterEach(() => {
  alPerderSesion(null)
  vi.unstubAllGlobals()
})

describe('clientes por área: 401 lleva al PIN', () => {
  it('un cliente lateral que recibe 401 llama al manejador y deja pasar el ApiError', async () => {
    const alPin = vi.fn()
    alPerderSesion(alPin)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(resp(401, {})))
    await expect(listarMudanza()).rejects.toMatchObject({ status: 401, detail: 'La sesión venció, volvé a entrar' })
    expect(alPin).toHaveBeenCalledTimes(1)
  })

  it('con el fetch inyectado también', async () => {
    const alPin = vi.fn()
    alPerderSesion(alPin)
    await expect(getUsoLimites(vi.fn().mockResolvedValue(resp(401, {})))).rejects.toBeInstanceOf(ApiError)
    expect(alPin).toHaveBeenCalledTimes(1)
  })

  it('otros errores no llevan al PIN', async () => {
    const alPin = vi.fn()
    alPerderSesion(alPin)
    await expect(pedir('/x', {}, { f: vi.fn().mockResolvedValue(resp(500, {})) })).rejects.toMatchObject({ status: 500 })
    expect(alPin).not.toHaveBeenCalled()
  })

  it('request (el cliente principal) no llama al manejador: lo hace su guard', async () => {
    const alPin = vi.fn()
    alPerderSesion(alPin)
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(401, {})) })).rejects.toMatchObject({ status: 401 })
    expect(alPin).not.toHaveBeenCalled()
  })
})

describe('errores de red', () => {
  it('pedir convierte la red caída en ApiError(0, seCorto())', async () => {
    await expect(pedir('/x', {}, { f: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) })).rejects.toMatchObject({ status: 0, detail: seCorto() })
  })
  it('pedirCrudo deja el TypeError tal cual (quien distingue "sin conexión")', async () => {
    await expect(pedirCrudo('/x', {}, { f: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) })).rejects.toBeInstanceOf(TypeError)
  })
})

describe('detalle del error', () => {
  it('toma detail o error del cuerpo', async () => {
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(409, { detail: 'ya hay' })) })).rejects.toMatchObject({ detail: 'ya hay', sinCuerpo: false })
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(400, { error: 'mal' })), motivoError: true })).rejects.toMatchObject({ detail: 'mal', sinCuerpo: false })
  })
  it('sin cuerpo y sin respaldo: texto HTTP marcado sinCuerpo', async () => {
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(500, {})) })).rejects.toMatchObject({ detail: 'HTTP 500', sinCuerpo: true })
  })
  it('con respaldo, lo usa (y el 401 usa el texto de sesión vencida)', async () => {
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(500, {})), fallo: 'No pude' })).rejects.toMatchObject({ detail: 'No pude', sinCuerpo: false })
  })
  it('lee el código de un detail con forma de objeto', async () => {
    await expect(request('/x', {}, { f: vi.fn().mockResolvedValue(resp(409, { detail: { codigo: 'reunion', mensaje: 'x' } })) })).rejects.toMatchObject({ status: 409, codigo: 'reunion' })
  })
})

describe('seguimiento de mutaciones', () => {
  it('una mutación cuenta como trabajo en curso mientras dura; un GET no', async () => {
    let suelta: (r: Response) => void = () => undefined
    const f = vi.fn().mockReturnValue(new Promise<Response>((r) => (suelta = r)))
    const p = pedir('/x', { method: 'POST', body: '{}' }, { f })
    expect(isWorking()).toBe(true)
    suelta(resp(200, {}))
    await p
    expect(isWorking()).toBe(false)
    const g = vi.fn().mockReturnValue(new Promise<Response>((r) => (suelta = r)))
    const q = pedir('/x', {}, { f: g })
    expect(isWorking()).toBe(false)
    suelta(resp(200, {}))
    await q
  })
})

describe('opciones del pedido', () => {
  it('sinPin: un 401 no lleva al PIN y la mutación no cuenta como trabajo en curso', async () => {
    const alPin = vi.fn()
    alPerderSesion(alPin)
    const f = vi.fn().mockImplementation(async () => {
      expect(isWorking()).toBe(false)
      return resp(401, {})
    })
    await expect(pedirCrudo('/api/registro/app', { method: 'POST', body: '{}' }, { f, sinPin: true })).rejects.toMatchObject({ status: 401 })
    await expect(pedir('/x', { method: 'POST' }, { f, sinPin: true })).rejects.toMatchObject({ status: 401 })
    expect(alPin).not.toHaveBeenCalled()
  })

  it('el error del cuerpo solo es el motivo con motivoError', async () => {
    const f = vi.fn().mockImplementation(async () => resp(500, { error: 'boom' }))
    await expect(pedir('/x', {}, { f, fallo: 'No pude' })).rejects.toMatchObject({ detail: 'No pude' })
    await expect(pedir('/x', {}, { f, fallo: 'No pude', motivoError: true })).rejects.toMatchObject({ detail: 'boom' })
  })
})
