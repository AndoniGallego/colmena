import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Problema, ProblemasApi } from '../api/problemasApi'

const { borrarProblema, limpiarVistos, marcarTodosVistos, cargarProblemas, marcarVisto, pz, setProblemasApi, sinVer, sinVerDe, abrirProblemas, cerrarProblemas, delFiltro } =
  await import('./problemas')

const p = (x: Partial<Problema>): Problema => ({
  id: 'a'.repeat(32), sesion_id: 'w1:p1', nombre: 'Back', tipo: 'otro', detalle: 'x', ts: 1, ultimo: 1, repeticiones: 1, visto: false, ...x,
})

function api(x: Partial<ProblemasApi>): ProblemasApi {
  return { listar: vi.fn().mockResolvedValue([]), visto: vi.fn(), vistos: vi.fn(), borrar: vi.fn(), limpiar: vi.fn(), ...x } as ProblemasApi
}

beforeEach(() => {
  pz.items = []
  pz.error = ''
  cerrarProblemas()
})

describe('problemas', () => {
  it('carga y cuenta los sin ver, en total y por sesión', async () => {
    setProblemasApi(api({ listar: vi.fn().mockResolvedValue([p({}), p({ id: 'b'.repeat(32), sesion_id: 'w2:p1' }), p({ id: 'c'.repeat(32), visto: true })]) }))
    await cargarProblemas()
    expect(sinVer.value).toBe(2)
    expect(sinVerDe('w1:p1')).toBe(1)
    expect(sinVerDe('w9:p9')).toBe(0)
  })

  it('abrir con una sesión filtra; sin sesión muestra todos', () => {
    pz.items = [p({}), p({ id: 'b'.repeat(32), sesion_id: 'w2:p1' })]
    abrirProblemas('w1:p1')
    expect(pz.open).toBe(true)
    expect(delFiltro().map((x) => x.id)).toEqual(['a'.repeat(32)])
    abrirProblemas('')
    expect(delFiltro()).toHaveLength(2)
  })

  it('marcar visto y borrar actualizan la lista', async () => {
    pz.items = [p({})]
    setProblemasApi(api({ visto: vi.fn().mockResolvedValue(p({ visto: true })), borrar: vi.fn().mockResolvedValue(true) }))
    await marcarVisto('a'.repeat(32))
    expect(pz.items[0].visto).toBe(true)
    await borrarProblema('a'.repeat(32))
    expect(pz.items).toEqual([])
  })

  it('un fallo deja el error legible y no toca la lista', async () => {
    pz.items = [p({})]
    setProblemasApi(api({ borrar: vi.fn().mockRejectedValue(new Error('boom')) }))
    await borrarProblema('a'.repeat(32))
    expect(pz.items).toHaveLength(1)
    expect(pz.error).not.toBe('')
  })

  it('con la hoja filtrada por sesión, marcar todos y limpiar vistos solo tocan esa sesión', async () => {
    const otra = p({ id: 'b'.repeat(32), sesion_id: 'w2:p1' })
    const vistoDeOtra = p({ id: 'd'.repeat(32), sesion_id: 'w2:p1', visto: true })
    const vistoMio = p({ id: 'c'.repeat(32), visto: true })
    const mock = api({ vistos: vi.fn().mockResolvedValue(undefined), limpiar: vi.fn().mockResolvedValue(undefined) })
    setProblemasApi(mock)
    pz.items = [p({}), otra, vistoMio, vistoDeOtra]
    abrirProblemas('w1:p1')
    await marcarTodosVistos()
    expect(mock.vistos).toHaveBeenCalledWith('w1:p1')
    expect(pz.items.find((x) => x.id === otra.id)?.visto).toBe(false)
    expect(pz.items.find((x) => x.id === 'a'.repeat(32))?.visto).toBe(true)
    await limpiarVistos()
    expect(mock.limpiar).toHaveBeenCalledWith('w1:p1')
    expect(pz.items.map((x) => x.id).sort()).toEqual([otra.id, vistoDeOtra.id].sort())
  })

  it('sin filtro sigue siendo global', async () => {
    const mock = api({ vistos: vi.fn().mockResolvedValue(undefined), limpiar: vi.fn().mockResolvedValue(undefined) })
    setProblemasApi(mock)
    pz.items = [p({}), p({ id: 'b'.repeat(32), sesion_id: 'w2:p1' })]
    abrirProblemas('')
    await marcarTodosVistos()
    expect(mock.vistos).toHaveBeenCalledWith(undefined)
    expect(pz.items.every((x) => x.visto)).toBe(true)
    await limpiarVistos()
    expect(mock.limpiar).toHaveBeenCalledWith(undefined)
    expect(pz.items).toEqual([])
  })
})
