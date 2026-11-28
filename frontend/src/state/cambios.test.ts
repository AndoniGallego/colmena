import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'

const getCambios = vi.fn()
const getArchivo = vi.fn()
const getFirma = vi.fn()
const putBase = vi.fn()
vi.mock('../api/cambiosApi', () => ({
  getCambios: (...a: unknown[]) => getCambios(...a),
  getArchivo: (...a: unknown[]) => getArchivo(...a),
  getFirma: (...a: unknown[]) => getFirma(...a),
  putBase: (...a: unknown[]) => putBase(...a),
}))

import { cambios, cargarArchivo, cargarCambios, elegirBase, elegirAlcance, limpiarCambios, revisarFirma } from './cambios'

const dato = (rama: string, extra: Record<string, unknown> = {}) => ({
  repo: true, rama, head: 'abc1234', base: 'main', base_auto: true, base_automatica: 'main', base_candidatas: [], alcance: 'todo', commits: [],
  commits_total: 0, sin_guardar: 0, archivos: [], archivos_total: 0, sin_seguimiento_total: 0, firma: 'f1', aviso: '', ...extra,
})

beforeEach(() => {
  for (const f of [getCambios, getArchivo, getFirma, putBase]) f.mockReset()
  limpiarCambios()
})

describe('cargarCambios', () => {
  it('guarda lo que llega y apaga loading', async () => {
    getCambios.mockResolvedValue(dato('f'))
    const p = cargarCambios('s1')
    expect(cambios.loading).toBe(true)
    await p
    expect(cambios.loading).toBe(false)
    expect(cambios.data?.rama).toBe('f')
    expect(cambios.sid).toBe('s1')
    expect(getCambios).toHaveBeenCalledWith('s1', { refrescar: false, alcance: 'todo' })
  })

  it('guarda el detalle del error y conserva lo anterior', async () => {
    getCambios.mockResolvedValueOnce(dato('f'))
    await cargarCambios('s1')
    getCambios.mockRejectedValueOnce(new ApiError(403, 'No permitida'))
    await cargarCambios('s1', true)
    expect(cambios.error).toBe('No permitida')
    expect(cambios.data?.rama).toBe('f')
  })

  it('ignora la respuesta de una sesión que ya no es la actual', async () => {
    let resolver: (v: unknown) => void = () => {}
    getCambios.mockReturnValueOnce(new Promise((r) => (resolver = r)))
    const vieja = cargarCambios('s1')
    getCambios.mockResolvedValueOnce(dato('nueva'))
    await cargarCambios('s2')
    resolver(dato('vieja'))
    await vieja
    expect(cambios.data?.rama).toBe('nueva')
    expect(cambios.sid).toBe('s2')
  })

  it('sin base cae a "sin commitear", y cuando aparece una base vuelve a Todo solo', async () => {
    getCambios.mockResolvedValueOnce(dato('f', { base: '', alcance: 'sin_commitear' }))
    await cargarCambios('s1')
    expect(cambios.alcance).toBe('sin_commitear')
    getCambios.mockResolvedValueOnce(dato('f'))
    await cargarCambios('s1', true)
    expect(getCambios).toHaveBeenLastCalledWith('s1', { refrescar: true, alcance: 'todo' })
    expect(cambios.alcance).toBe('todo')
  })

  it('"sin commitear" elegido a mano se respeta aunque haya base', async () => {
    getCambios.mockResolvedValue(dato('f', { alcance: 'sin_commitear' }))
    await cargarCambios('s1')
    await elegirAlcance('sin_commitear')
    await cargarCambios('s1', true)
    expect(getCambios).toHaveBeenLastCalledWith('s1', { refrescar: true, alcance: 'sin_commitear' })
  })

  it('cambiar de sesión descarta los datos de la anterior y vuelve a Todo', async () => {
    getCambios.mockResolvedValueOnce(dato('f'))
    await cargarCambios('s1')
    cambios.alcance = 'sin_commitear'
    getCambios.mockReturnValueOnce(new Promise(() => {}))
    void cargarCambios('s2')
    expect(cambios.data).toBeNull()
    expect(cambios.alcance).toBe('todo')
  })
})

describe('diff por archivo', () => {
  it('lo pide con la base y el alcance de la lista y lo guarda', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    getArchivo.mockResolvedValue({ path: 'a.ts', diff: '@@', truncado: false, head: 'abc1234' })
    const p = cargarArchivo('a.ts')
    expect(cambios.diffs['a.ts'].loading).toBe(true)
    await p
    expect(getArchivo).toHaveBeenCalledWith('s1', 'a.ts', { alcance: 'todo', base: 'main' })
    expect(cambios.diffs['a.ts']).toMatchObject({ diff: '@@', loading: false, error: '' })
    await cargarArchivo('a.ts')
    expect(getArchivo).toHaveBeenCalledTimes(1)
  })

  it('un error queda en el archivo, para reintentar', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    getArchivo.mockRejectedValueOnce(new ApiError(404, 'Ese archivo no está entre los cambios: tocá Actualizar'))
    await cargarArchivo('a.ts')
    expect(cambios.diffs['a.ts'].error).toContain('no está entre los cambios')
    getArchivo.mockResolvedValueOnce({ path: 'a.ts', diff: '@@ x', truncado: false, head: '' })
    await cargarArchivo('a.ts')
    expect(cambios.diffs['a.ts'].diff).toBe('@@ x')
  })

  it('si la lista se recarga mientras baja un diff, el archivo no queda cargando para siempre', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    let soltar: (v: unknown) => void = () => {}
    getArchivo.mockReturnValueOnce(new Promise((r) => { soltar = r }))
    const p = cargarArchivo('a.ts')
    await cargarCambios('s1', true)
    soltar({ path: 'a.ts', diff: '@@ viejo', truncado: false, head: '' })
    await p
    expect(cambios.diffs['a.ts']?.loading ?? false).toBe(false)
    getArchivo.mockResolvedValueOnce({ path: 'a.ts', diff: '@@ nuevo', truncado: false, head: '' })
    await cargarArchivo('a.ts')
    expect(cambios.diffs['a.ts']).toMatchObject({ diff: '@@ nuevo', loading: false })
  })

  it('si la firma cambia al actualizar, se tiran los diffs guardados', async () => {
    getCambios.mockResolvedValueOnce(dato('f'))
    await cargarCambios('s1')
    getArchivo.mockResolvedValue({ path: 'a.ts', diff: '@@', truncado: false, head: '' })
    await cargarArchivo('a.ts')
    getCambios.mockResolvedValueOnce(dato('f'))
    await cargarCambios('s1', true)
    expect(cambios.diffs['a.ts']).toBeDefined()
    getCambios.mockResolvedValueOnce(dato('f', { firma: 'f2' }))
    await cargarCambios('s1', true)
    expect(cambios.diffs['a.ts']).toBeUndefined()
  })
})

describe('alcance, base y cambios nuevos', () => {
  it('elegir alcance recarga con ese alcance', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    await elegirAlcance('commit:abc1234')
    expect(cambios.alcance).toBe('commit:abc1234')
    expect(getCambios).toHaveBeenLastCalledWith('s1', { refrescar: false, alcance: 'commit:abc1234' })
  })

  it('elegir base la guarda en el servidor y recarga', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    putBase.mockResolvedValue(undefined)
    await elegirBase('develop')
    expect(putBase).toHaveBeenCalledWith('s1', 'develop')
    expect(getCambios).toHaveBeenLastCalledWith('s1', { refrescar: true, alcance: 'todo' })
    putBase.mockRejectedValueOnce(new ApiError(400, 'Esa base no está entre las candidatas'))
    await elegirBase('x')
    expect(cambios.error).toBe('Esa base no está entre las candidatas')
  })

  it('revisarFirma solo avisa: no recarga sola', async () => {
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    getFirma.mockResolvedValueOnce('f1')
    await revisarFirma()
    expect(cambios.nuevos).toBe(false)
    getFirma.mockResolvedValueOnce('f2')
    await revisarFirma()
    expect(getFirma).toHaveBeenLastCalledWith('s1', { alcance: 'todo', base: 'main' })
    expect(cambios.nuevos).toBe(true)
    expect(getCambios).toHaveBeenCalledTimes(1)
    await cargarCambios('s1', true)
    expect(cambios.nuevos).toBe(false)
  })

  it('revisarFirma sin datos no pide nada y un error no molesta', async () => {
    await revisarFirma()
    expect(getFirma).not.toHaveBeenCalled()
    getCambios.mockResolvedValue(dato('f'))
    await cargarCambios('s1')
    getFirma.mockRejectedValueOnce(new ApiError(0, 'corte'))
    await revisarFirma()
    expect(cambios.nuevos).toBe(false)
    expect(cambios.error).toBe('')
  })
})
