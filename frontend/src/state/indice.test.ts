import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'
import { normalizeIndice } from '../api/indiceApi'
import {
  abrirArchivo, cargarIndice, cargarMensaje, commitearIndice, indice, limpiarIndice, mover, pedirMensajeSesion, setIndiceApi,
} from './indice'

const api = {
  estado: vi.fn(),
  archivo: vi.fn(),
  preparar: vi.fn(),
  sacar: vi.fn(),
  commit: vi.fn(),
  mensaje: vi.fn(),
  pedir: vi.fn(),
}

const est = (firma: string, extra: Record<string, unknown> = {}) => normalizeIndice({
  repo: true, rama: 'feature/x', head: 'abc1234', firma,
  staged: [{ path: 'a.ts', estado: 'M' }], unstaged: [{ path: 'b.ts', estado: 'M' }], nuevos: [], ...extra,
})

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset()
  setIndiceApi(api)
  limpiarIndice()
})

describe('cargarIndice', () => {
  it('guarda el estado y apaga loading', async () => {
    api.estado.mockResolvedValue(est('f1'))
    await cargarIndice('s1')
    expect(api.estado).toHaveBeenCalledWith('s1')
    expect(indice.data?.firma).toBe('f1')
    expect(indice.loading).toBe(false)
  })

  it('una respuesta de otra sesión no pisa la actual', async () => {
    let soltar: (v: unknown) => void = () => {}
    api.estado.mockReturnValueOnce(new Promise((r) => { soltar = r }))
    const vieja = cargarIndice('s1')
    api.estado.mockResolvedValueOnce(est('f2'))
    await cargarIndice('s2')
    soltar(est('f1'))
    await vieja
    expect(indice.sid).toBe('s2')
    expect(indice.data?.firma).toBe('f2')
  })

  it('un error queda a la vista', async () => {
    api.estado.mockRejectedValue(new ApiError(500, 'roto'))
    await cargarIndice('s1')
    expect(indice.error).toBe('roto')
  })

  it('una lectura que sale bien limpia el error anterior', async () => {
    api.estado.mockRejectedValueOnce(new ApiError(500, 'roto')).mockResolvedValueOnce(est('f1'))
    await cargarIndice('s1')
    expect(indice.error).toBe('roto')
    await cargarIndice('s1')
    expect(indice.error).toBe('')
  })
})

describe('mover (preparar y sacar)', () => {
  it('preparar manda la firma vista, recarga y tira las partes guardadas', async () => {
    api.estado.mockResolvedValueOnce(est('f1')).mockResolvedValueOnce(est('f2'))
    api.archivo.mockResolvedValue({ path: 'b.ts', lado: 'unstaged', hunks: [], por_hunk: true })
    await cargarIndice('s1')
    await abrirArchivo('unstaged', 'b.ts')
    expect(Object.keys(indice.archivos)).toEqual(['unstaged:b.ts'])
    expect(await mover('preparar', [{ path: 'b.ts', hunks: ['abcdefabcdef'] }])).toBe(true)
    expect(api.preparar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'b.ts', hunks: ['abcdefabcdef'] }])
    expect(indice.data?.firma).toBe('f2')
    expect(indice.archivos).toEqual({})
    expect(indice.ocupado).toBe(false)
  })

  it('si la sesión siguió trabajando (409), muestra el motivo y recarga igual', async () => {
    api.estado.mockResolvedValueOnce(est('f1')).mockResolvedValueOnce(est('f3'))
    api.sacar.mockRejectedValue(new ApiError(409, 'La sesión siguió trabajando: actualizá'))
    await cargarIndice('s1')
    expect(await mover('sacar', [{ path: 'a.ts' }])).toBe(false)
    expect(indice.error).toMatch(/siguió trabajando/)
    expect(indice.data?.firma).toBe('f3')
  })

  it('sin estado cargado no manda nada', async () => {
    expect(await mover('preparar', [{ path: 'x' }])).toBe(false)
    expect(api.preparar).not.toHaveBeenCalled()
  })

  it('no se pisan dos acciones a la vez', async () => {
    api.estado.mockResolvedValue(est('f1'))
    await cargarIndice('s1')
    let soltar: () => void = () => {}
    api.preparar.mockReturnValueOnce(new Promise<void>((r) => { soltar = r }))
    const primera = mover('preparar', [{ path: 'b.ts' }])
    expect(await mover('preparar', [{ path: 'b.ts' }])).toBe(false)
    soltar()
    expect(await primera).toBe(true)
    expect(api.preparar).toHaveBeenCalledTimes(1)
  })
})

describe('commit y mensaje', () => {
  it('commitea con la firma, recarga y limpia la propuesta', async () => {
    api.estado.mockResolvedValueOnce(est('f1')).mockResolvedValueOnce(est('f2', { staged: [] }))
    api.commit.mockResolvedValue({ sha: 'abc1234', titulo: 'feat: x', rama: 'feature/x' })
    api.mensaje.mockResolvedValue({ borrador: 'feat: actualiza a.ts', propuesta: 'feat(a): propuesta' })
    await cargarIndice('s1')
    await cargarMensaje()
    expect(indice.mensaje).toMatchObject({ borrador: 'feat: actualiza a.ts', propuesta: 'feat(a): propuesta' })
    const r = await commitearIndice('feat: x', 'main')
    expect(api.commit).toHaveBeenCalledWith('s1', 'f1', 'feat: x', 'main')
    expect(r?.sha).toBe('abc1234')
    expect(indice.data?.staged).toEqual([])
    expect(indice.mensaje.propuesta).toBe('')
  })

  it('un commit rechazado devuelve null con el motivo', async () => {
    api.estado.mockResolvedValue(est('f1'))
    api.commit.mockRejectedValue(new ApiError(409, 'main es una rama protegida'))
    await cargarIndice('s1')
    expect(await commitearIndice('feat: x')).toBeNull()
    expect(indice.error).toMatch(/protegida/)
  })

  it('pedir el mensaje a la sesión manda un id y marca el pedido', async () => {
    api.estado.mockResolvedValue(est('f1'))
    await cargarIndice('s1')
    expect(await pedirMensajeSesion()).toBe(true)
    expect(api.pedir.mock.calls[0][0]).toBe('s1')
    expect(api.pedir.mock.calls[0][1]).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
    expect(indice.mensaje.pedido).toBe(true)
  })
})
