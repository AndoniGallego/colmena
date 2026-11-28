// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref, shallowRef } from 'vue'
import type { LibItem } from '../api/types'

const h = vi.hoisted(() => ({
  getLibraryItem: vi.fn(),
  getLibrary: vi.fn(),
  quitarLibrary: vi.fn(async (_ids: string[]) => undefined),
  getLibrarySessions: vi.fn(async () => []),
}))

vi.mock('./app', () => ({
  auth: ref('ready'),
  boardState: shallowRef({ connection: 'live', board: null }),
  getLibrary: h.getLibrary,
  getLibraryItem: h.getLibraryItem,
  getLibrarySessions: h.getLibrarySessions,
  libraryEvent: ref<{ ids: string[]; n: number } | null>(null),
  quitarLibrary: h.quitarLibrary,
}))
vi.mock('../motion', () => ({ isSoft: () => true }))
vi.mock('../lib/viewport', () => ({ desktop: ref(true) }))
vi.mock('./session', () => ({ openSessionChat: vi.fn(), openSessionId: ref(null) }))

const { lib, libItems, loadLibrary, loadMoreLibrary, overlayItem, quitarConDeshacer } = await import('./biblioteca')
const { ocultos } = await import('./ocultos')
const { libraryEvent } = await import('./app')
const { ApiError } = await import('../api/types')
const { avisosAccion, reiniciarAvisosAccion } = await import('./avisoAccion')

const it_ = (id: string, ts: string): LibItem => ({ id, ts, kind: 'imagen', title: id }) as unknown as LibItem
const A = it_('a'.repeat(32), '2026-11-27T10:00:00')
const B = it_('b'.repeat(32), '2026-11-27T09:00:00')
const C = it_('c'.repeat(32), '2026-11-27T08:00:00')

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  reiniciarAvisosAccion()
  libItems.value = [A, B, C]
  lib.total = 3
  lib.selectedId = null
  overlayItem.value = null
  ocultos.value = new Set()
})
afterEach(() => {
  reiniciarAvisosAccion()
  vi.useRealTimers()
})

describe('quitarConDeshacer', () => {
  it('saca el ítem al instante, avisa y no llama al servidor antes de 5 s', async () => {
    quitarConDeshacer([A.id])
    expect(libItems.value.map((i) => i.id)).toEqual([B.id, C.id])
    expect(lib.total).toBe(2)
    expect(avisosAccion[0].texto).toBe('Quitado de la Biblioteca')
    await vi.advanceTimersByTimeAsync(4999)
    expect(h.quitarLibrary).not.toHaveBeenCalled()
  })

  it('al vencer llama una vez a quitarLibrary con los ids', async () => {
    quitarConDeshacer([A.id, B.id])
    expect(avisosAccion[0].texto).toBe('2 quitados de la Biblioteca')
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.quitarLibrary).toHaveBeenCalledTimes(1)
    expect(h.quitarLibrary).toHaveBeenCalledWith([A.id, B.id])
    expect(libItems.value.map((i) => i.id)).toEqual([C.id])
  })

  it('Deshacer lo devuelve en su lugar y nunca llama al servidor', async () => {
    quitarConDeshacer([A.id])
    avisosAccion[0].tocar()
    expect(libItems.value.map((i) => i.id)).toEqual([A.id, B.id, C.id])
    expect(lib.total).toBe(3)
    await vi.advanceTimersByTimeAsync(60000)
    expect(h.quitarLibrary).not.toHaveBeenCalled()
  })

  it('si el servidor falla al vencer, vuelve y avisa', async () => {
    h.quitarLibrary.mockRejectedValueOnce(new Error('x'))
    quitarConDeshacer([A.id])
    await vi.advanceTimersByTimeAsync(5000)
    expect(libItems.value.map((i) => i.id)).toEqual([A.id, B.id, C.id])
    expect(lib.total).toBe(3)
    expect(avisosAccion.map((a) => a.texto)).toEqual(['No pude borrarlo'])
  })

  it('si el visor mostraba el ítem, se cierra', () => {
    lib.selectedId = A.id
    lib.fullscreen = true
    quitarConDeshacer([A.id])
    expect(lib.selectedId).toBeNull()
    expect(lib.fullscreen).toBe(false)
  })

  it('dos quitados seguidos tienen cada uno su Deshacer', async () => {
    quitarConDeshacer([A.id])
    quitarConDeshacer([B.id])
    expect(avisosAccion).toHaveLength(2)
    avisosAccion[0].tocar()
    expect(libItems.value.map((i) => i.id)).toEqual([A.id, C.id])
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.quitarLibrary).toHaveBeenCalledTimes(1)
    expect(h.quitarLibrary).toHaveBeenCalledWith([B.id])
  })

  it('una recarga con el borrado pendiente no vuelve a mostrar el ítem', async () => {
    quitarConDeshacer([A.id])
    h.getLibrary.mockResolvedValueOnce({ items: [A, B, C], cursor: null, total: 3, indexando: false })
    await loadLibrary()
    expect(libItems.value.map((i) => i.id)).toEqual([B.id, C.id])
    expect(lib.total).toBe(2)
  })

  it('cargar más con el borrado pendiente tampoco lo trae de vuelta', async () => {
    quitarConDeshacer([A.id])
    lib.cursor = 'c1'
    h.getLibrary.mockResolvedValueOnce({ items: [A, it_('d'.repeat(32), '2026-11-27T07:00:00')], cursor: null, total: 4, indexando: false })
    await loadMoreLibrary()
    expect(libItems.value.map((i) => i.id)).toEqual([B.id, C.id, 'd'.repeat(32)])
  })

  it('quitar dos veces el mismo ítem pendiente no duplica el aviso ni el borrado', async () => {
    quitarConDeshacer([A.id])
    quitarConDeshacer([A.id])
    expect(avisosAccion).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.quitarLibrary).toHaveBeenCalledTimes(1)
  })

  it('si falla un lote ya borrado, solo vuelve lo que sigue en el servidor', async () => {
    const muchos = Array.from({ length: 501 }, (_, n) => it_(`x${n}`, '2026-11-27T06:00:00'))
    libItems.value = muchos
    lib.total = 501
    h.quitarLibrary.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('x'))
    quitarConDeshacer(muchos.map((i) => i.id))
    await vi.advanceTimersByTimeAsync(5000)
    expect(libItems.value.map((i) => i.id)).toEqual(['x500'])
    expect(lib.total).toBe(1)
  })

  it('con 401 no avisa ni vuelve a mostrar nada', async () => {
    h.quitarLibrary.mockRejectedValueOnce(new ApiError(401, 'no'))
    quitarConDeshacer([A.id])
    await vi.advanceTimersByTimeAsync(5000)
    expect(avisosAccion).toHaveLength(0)
    expect(libItems.value.map((i) => i.id)).toEqual([B.id, C.id])
  })

  it('al ocultar marca removing para el reflow y lo suelta al renderizar', async () => {
    quitarConDeshacer([A.id])
    expect(lib.removing).toBe(true)
    await nextTick()
    expect(lib.removing).toBe(false)
  })

  it('un aviso en vivo de un ítem pendiente no suma al total', async () => {
    lib.loaded = true
    quitarConDeshacer([A.id])
    expect(lib.total).toBe(2)
    h.getLibraryItem.mockResolvedValueOnce(A)
    libraryEvent.value = { ids: [A.id], n: 1 }
    await vi.advanceTimersByTimeAsync(0)
    expect(lib.total).toBe(2)
    expect(libItems.value.map((i) => i.id)).toEqual([B.id, C.id])
  })
})
