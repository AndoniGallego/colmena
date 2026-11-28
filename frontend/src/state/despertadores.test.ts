import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Despertador, DespertadoresApi } from '../api/despertadoresApi'

vi.mock('../motion', () => ({ haptic: () => {} }))

const { abrirDespertar, cancelarDespertador, cargarDespertadores, cerrarDespertar, dz, delaSesion, programar, relojDeSesion, setDespertadoresApi } =
  await import('./despertadores')

const d = (p: Partial<Despertador>): Despertador => ({
  id: 'a'.repeat(32), texto: 'Retomá', estado: 'pendiente', disparo: { tipo: 'en', minutos: 15 }, cuando_texto: '15:30',
  vence: 1700000000, destino: { pane_id: 'w1:p1', nombre: 'Backend' }, origen: 'ando', creado: 1, ...p,
})

function api(p: Partial<DespertadoresApi>): DespertadoresApi {
  return { listar: vi.fn().mockResolvedValue([]), crear: vi.fn(), cancelar: vi.fn(), ...p } as DespertadoresApi
}

beforeEach(() => {
  dz.items = []
  dz.error = ''
  dz.busy = false
  cerrarDespertar()
})

describe('despertadores', () => {
  it('carga la lista y el relojito sale de ahí', async () => {
    setDespertadoresApi(api({ listar: vi.fn().mockResolvedValue([d({})]) }))
    await cargarDespertadores()
    expect(dz.loaded).toBe(true)
    expect(relojDeSesion('w1:p1')).toBe('15:30')
  })

  it('abrir la hoja la deja apuntando a esa sesión y lista solo los suyos', () => {
    dz.items = [d({}), d({ id: 'b'.repeat(32), destino: { pane_id: 'w2:p1', nombre: 'Otra' } })]
    abrirDespertar('w1:p1', 'Backend')
    expect(dz.open).toBe(true)
    expect(dz.pane).toBe('w1:p1')
    expect(delaSesion().map((x) => x.id)).toEqual(['a'.repeat(32)])
  })

  it('programar manda a la sesión abierta, suma el nuevo arriba y no cierra la hoja', async () => {
    const nuevo = d({ id: 'n'.repeat(32) })
    const crear = vi.fn().mockResolvedValue(nuevo)
    setDespertadoresApi(api({ crear }))
    abrirDespertar('w1:p1', 'Backend')
    expect(await programar('  Retomá  ', { tipo: 'en', minutos: 30 })).toBe(true)
    expect(crear).toHaveBeenCalledWith('w1:p1', 'Retomá', { tipo: 'en', minutos: 30 })
    expect(dz.items[0].id).toBe('n'.repeat(32))
    expect(dz.open).toBe(true)
  })

  it('si el servidor rechaza, queda su mensaje y nada nuevo en la lista', async () => {
    const { ApiError } = await import('../api/types')
    setDespertadoresApi(api({ crear: vi.fn().mockRejectedValue(new ApiError(404, 'Esa sesión ya no está abierta')) }))
    abrirDespertar('w1:p1', 'Backend')
    expect(await programar('Hola', { tipo: 'en', minutos: 15 })).toBe(false)
    expect(dz.error).toBe('Esa sesión ya no está abierta')
    expect(dz.items).toEqual([])
  })

  it('sin texto o sin disparo no llama al servidor', async () => {
    const crear = vi.fn()
    setDespertadoresApi(api({ crear }))
    abrirDespertar('w1:p1', 'Backend')
    expect(await programar('   ', { tipo: 'en', minutos: 15 })).toBe(false)
    expect(await programar('Hola', null)).toBe(false)
    expect(crear).not.toHaveBeenCalled()
  })

  it('cancelar lo marca cancelado al instante y vuelve atrás si falla', async () => {
    dz.items = [d({})]
    setDespertadoresApi(api({ cancelar: vi.fn().mockRejectedValue(new Error('red')) }))
    expect(await cancelarDespertador('a'.repeat(32))).toBe(false)
    expect(dz.items[0].estado).toBe('pendiente')
    expect(dz.error).not.toBe('')

    const cancelar = vi.fn().mockResolvedValue(d({ estado: 'cancelado' }))
    setDespertadoresApi(api({ cancelar }))
    expect(await cancelarDespertador('a'.repeat(32))).toBe(true)
    expect(cancelar).toHaveBeenCalledWith('a'.repeat(32))
    expect(dz.items[0].estado).toBe('cancelado')
    expect(relojDeSesion('w1:p1')).toBe('')
  })
})
