import { readFileSync } from 'node:fs'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'

const putOrden = vi.fn()
const putOrdenPestanas = vi.fn()
const putPlegadas = vi.fn()
const putSilencio = vi.fn()
const putDesplegadas = vi.fn()

vi.mock('./app', async () => ({
  auth: { value: 'ready' },
  ordenTableroEvent: { value: null },
  ordenPestanasEvent: { value: null },
  plegadasEvent: { value: null },
  desplegadasEvent: (await import('vue')).shallowRef(null),
  silenciadasEvent: { value: null },
  setOrdenTablero: (...a: unknown[]) => putOrden(...a),
  setOrdenPestanas: (...a: unknown[]) => putOrdenPestanas(...a),
  setPlegadas: (...a: unknown[]) => putPlegadas(...a),
  setSilencio: (...a: unknown[]) => putSilencio(...a),
  setDesplegadas: (...a: unknown[]) => putDesplegadas(...a),
  getOrdenTablero: vi.fn(async () => ({ orden: [], pestanas: {}, plegadas: [] })),
}))

const {
  ordenError,
  plegadasError,
  ordenGuardado,
  ordenPestanasGuardado,
  plegadasGuardado,
  silenciadasGuardado,
  silencioError,
  silenciarSesion,
  guardarOrden,
  guardarOrdenPestanas,
  guardarPlegadas,
  cargarOrdenTablero,
  plegadasIguales,
  desplegadasGuardado,
  desplegadasError,
  alternarDesplegada,
  desplegarClaves,
  initOrdenTablero,
} = await import('./ordenTablero')

describe('ordenTablero', () => {
  beforeEach(() => {
    putOrden.mockReset()
    putOrdenPestanas.mockReset()
    ordenGuardado.value = []
    ordenPestanasGuardado.value = {}
    ordenError.value = ''
  })

  it('carga orden del servidor', async () => {
    putOrden.mockResolvedValueOnce(undefined)
    await cargarOrdenTablero()
    expect(ordenGuardado.value).toEqual([])
  })

  it('revierte y guarda ordenError si falla guardarOrden', async () => {
    ordenGuardado.value = ['a']
    putOrden.mockRejectedValueOnce(new ApiError(500, 'x'))
    await guardarOrden(['b', 'a'])
    expect(ordenGuardado.value).toEqual(['a'])
    expect(ordenError.value).toBe('No pude guardar el orden')
  })

  it('revierte y guarda ordenError si falla guardarOrdenPestanas', async () => {
    ordenPestanasGuardado.value = { g1: ['t1'] }
    putOrdenPestanas.mockRejectedValueOnce(new ApiError(500, 'x'))
    await guardarOrdenPestanas('g1', ['t2', 't1'])
    expect(ordenPestanasGuardado.value).toEqual({ g1: ['t1'] })
    expect(ordenError.value).toBe('No pude guardar el orden')
  })

  it('SSE plegadas idénticas no reescribe el estado', () => {
    expect(plegadasIguales(['w1', 'w2'], ['w1', 'w2'])).toBe(true)
    plegadasGuardado.value = ['w1', 'w2']
    const refBefore = plegadasGuardado.value
    const next = ['w1', 'w2']
    if (!plegadasIguales(plegadasGuardado.value, next)) plegadasGuardado.value = next
    expect(plegadasGuardado.value).toBe(refBefore)
    const src = readFileSync('src/state/ordenTablero.ts', 'utf8')
    expect(src).toMatch(/plegadasIguales\(plegadasGuardado\.value, next\)/)
  })

  it('revierte plegadas si falla guardarPlegadas', async () => {
    plegadasGuardado.value = ['w1']
    putPlegadas.mockRejectedValueOnce(new ApiError(500, 'x'))
    await guardarPlegadas(['w1', 'w2'])
    expect(plegadasGuardado.value).toEqual(['w1'])
    expect(plegadasError.value).toBe('No pude guardar si está plegada')
  })
})

describe('silenciadas', () => {
  beforeEach(() => {
    putSilencio.mockReset()
    silenciadasGuardado.value = []
    silencioError.value = null
  })

  it('al tocar actualiza al instante y llama a la API con sid y valor', async () => {
    let fin!: () => void
    putSilencio.mockReturnValueOnce(new Promise<void>((r) => (fin = r)))
    const p = silenciarSesion('s1', true)
    expect(silenciadasGuardado.value).toEqual(['s1'])
    expect(putSilencio).toHaveBeenCalledWith('s1', true)
    fin()
    await p
    expect(silenciadasGuardado.value).toEqual(['s1'])
  })

  it('quita el silencio', async () => {
    silenciadasGuardado.value = ['s1', 's2']
    putSilencio.mockResolvedValueOnce(undefined)
    await silenciarSesion('s1', false)
    expect(silenciadasGuardado.value).toEqual(['s2'])
  })

  it('vuelve atrás si el PUT falla', async () => {
    silenciadasGuardado.value = ['s2']
    putSilencio.mockRejectedValueOnce(new ApiError(500, 'x'))
    await silenciarSesion('s1', true)
    expect(silenciadasGuardado.value).toEqual(['s2'])
    putSilencio.mockRejectedValueOnce(new ApiError(500, 'x'))
    await silenciarSesion('s2', false)
    expect(silenciadasGuardado.value).toEqual(['s2'])
  })

  it('si el PUT falla avisa en la fila de esa sesión y el próximo toque lo limpia', async () => {
    putSilencio.mockRejectedValueOnce(new ApiError(500, 'x'))
    await silenciarSesion('s1', true)
    expect(silencioError.value).toEqual({ sid: 's1', texto: 'No pude cambiar el silencio' })
    putSilencio.mockResolvedValueOnce(undefined)
    await silenciarSesion('s1', true)
    expect(silencioError.value).toBeNull()
  })

  it('un 401 vuelve atrás sin error propio (lo maneja el login)', async () => {
    putSilencio.mockRejectedValueOnce(new ApiError(401, 'x'))
    await silenciarSesion('s1', true)
    expect(silenciadasGuardado.value).toEqual([])
    expect(silencioError.value).toBeNull()
  })

  it('carga las silenciadas del servidor', async () => {
    const app = await import('./app')
    vi.mocked(app.getOrdenTablero).mockResolvedValueOnce({ orden: [], pestanas: {}, plegadas: [], silenciadas: ['z'] })
    await cargarOrdenTablero()
    expect(silenciadasGuardado.value).toEqual(['z'])
  })

  describe('desplegadas', () => {
    beforeEach(() => {
      putDesplegadas.mockReset()
      putDesplegadas.mockResolvedValue(undefined)
      desplegadasGuardado.value = []
      desplegadasError.value = ''
    })

    it('alternar agrega y saca la clave', async () => {
      await alternarDesplegada('s1', new Set(['s1']))
      expect(desplegadasGuardado.value).toEqual(['s1'])
      expect(putDesplegadas).toHaveBeenLastCalledWith(['s1'])
      await alternarDesplegada('s1', new Set(['s1']))
      expect(desplegadasGuardado.value).toEqual([])
      expect(putDesplegadas).toHaveBeenLastCalledWith([])
    })

    it('poda las claves que ya no están vivas, salvo con vivas vacío', async () => {
      desplegadasGuardado.value = ['viejo', 's1']
      await alternarDesplegada('s2', new Set(['s1', 's2']))
      expect(desplegadasGuardado.value).toEqual(['s1', 's2'])
      desplegadasGuardado.value = ['viejo', 's1']
      await alternarDesplegada('s2', new Set())
      expect(desplegadasGuardado.value).toEqual(['viejo', 's1', 's2'])
    })

    it('si el PUT falla vuelve atrás y avisa, salvo 401', async () => {
      desplegadasGuardado.value = ['a']
      putDesplegadas.mockRejectedValueOnce(new ApiError(500, 'x'))
      await alternarDesplegada('b', new Set(['a', 'b']))
      expect(desplegadasGuardado.value).toEqual(['a'])
      expect(desplegadasError.value).toBe('No se pudo guardar qué ayudantes se ven')
      desplegadasError.value = ''
      putDesplegadas.mockRejectedValueOnce(new ApiError(401, 'x'))
      await alternarDesplegada('b', new Set(['a', 'b']))
      expect(desplegadasError.value).toBe('')
    })

    it('desplegar varias claves hace una sola escritura con las que faltan', async () => {
      desplegadasGuardado.value = ['a']
      await desplegarClaves(['a', 'b', 'c'], new Set(['a', 'b', 'c']))
      expect(putDesplegadas).toHaveBeenCalledTimes(1)
      expect(putDesplegadas).toHaveBeenCalledWith(['a', 'b', 'c'])
      expect(desplegadasGuardado.value).toEqual(['a', 'b', 'c'])
    })

    it('desplegar claves ya desplegadas no escribe', async () => {
      desplegadasGuardado.value = ['a', 'b']
      await desplegarClaves(['b', 'a'], new Set(['a', 'b']))
      expect(putDesplegadas).not.toHaveBeenCalled()
    })

    it('si falla la escritura de varias claves vuelve atrás y avisa', async () => {
      desplegadasGuardado.value = ['a']
      putDesplegadas.mockRejectedValueOnce(new ApiError(500, 'x'))
      await desplegarClaves(['b', 'c'], new Set(['a', 'b', 'c']))
      expect(desplegadasGuardado.value).toEqual(['a'])
      expect(desplegadasError.value).toBe('No se pudo guardar qué ayudantes se ven')
    })

    it('el evento SSE reemplaza lo guardado', async () => {
      const app = await import('./app')
      initOrdenTablero()
      ;(app.desplegadasEvent as { value: unknown }).value = { desplegadas: ['x', 'y'], n: 1 }
      await nextTick()
      expect(desplegadasGuardado.value).toEqual(['x', 'y'])
    })

    it('cargar sin desplegadas deja []', async () => {
      desplegadasGuardado.value = ['z']
      await cargarOrdenTablero()
      expect(desplegadasGuardado.value).toEqual([])
    })
  })
})
