import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('location', { search: '', pathname: '/', hash: '' })
})

vi.mock('./app', () => ({
  auth: { value: 'ready' },
  mrsEvent: { value: 0 },
}))

vi.mock('../lib/viewport', () => ({ desktop: { value: true } }))
vi.mock('../lib/historyEntry', () => ({ historyEntry: () => ({ push: vi.fn(), back: vi.fn(() => false) }) }))

import type { Mr } from '../api/mrsApi'
const { httpMrsApi, normalizeMr } = await import('../api/mrsApi')
const { abrirSesion, cargarMrs, confirmarPin, descartar, enCamino, enPausa, irAMr, mrs, mrsPin, mrsRequest, mrsVisible, necesitan, pausar, pedirActualizacion, pedirPin, pendientesMrs, ponerVigilar, reintentarVistos, sesionDeMr, setMrsApi, visibles } = await import('./mrs')

function mk(partial: Partial<Mr> & { ref: string; rol?: 'autor' | 'revisor'; pausado?: boolean }): Mr {
  const { ref, rol, pausado, ...rest } = partial
  const base = normalizeMr({
    project_id: 7,
    iid: 1,
    repo: 'g/r',
    repo_corto: 'r',
    titulo: 'feat: x',
    rama: 'feature/x',
    target: 'main',
    rol: rol ?? 'revisor',
    sha: 'a'.repeat(40),
    pipeline: { estado: 'ok', id: 1, url: '' },
    pausado: pausado ?? false,
    ref,
    ...rest,
  })!
  return base
}

describe('mrs pausa', () => {
  beforeEach(() => {
    mrs.items = []
    mrs.filtro = 'todos'
    mrs.busy = null
    setMrsApi(httpMrsApi)
  })

  it('pendientesMrs cuenta lo que necesita algo y, como visibles, ignora pausados', () => {
    mrs.items = [
      mk({ ref: '8:2', rol: 'revisor', pausado: true, necesita: [{ clave: 'review:a', tipo: 'review', texto: 'x' }] }),
      mk({ ref: '9:3', rol: 'revisor', pausado: false, necesita: [{ clave: 'review:a', tipo: 'review', texto: 'x' }] }),
      mk({ ref: '9:4', rol: 'revisor', pausado: false, aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: true } }),
    ]
    expect(pendientesMrs.value).toBe(1)
    expect(visibles.value.map((m) => m.ref)).toEqual(['9:3', '9:4'])
    expect(enPausa.value.map((m) => m.ref)).toEqual(['8:2'])
  })

  it('enPausa respeta el filtro', () => {
    mrs.items = [
      mk({ ref: '7:1', rol: 'autor', pausado: true }),
      mk({ ref: '8:2', rol: 'revisor', pausado: true }),
    ]
    mrs.filtro = 'revisor'
    expect(enPausa.value.map((m) => m.ref)).toEqual(['8:2'])
  })

  it('pausar optimista con rollback si falla el api', async () => {
    mrs.items = [mk({ ref: '7:1', rol: 'autor', pausado: false })]
    setMrsApi({
      pausar: vi.fn().mockRejectedValue(new Error('red')),
    } as any)
    const ok = await pausar('7:1', true)
    expect(ok).toBe(false)
    expect(mrs.items[0].pausado).toBe(false)

    setMrsApi({ pausar: vi.fn().mockResolvedValue(undefined) } as any)
    const ok2 = await pausar('7:1', true)
    expect(ok2).toBe(true)
    expect(mrs.items[0].pausado).toBe(true)
  })

  it('pausar invalida un cargarMrs en vuelo', async () => {
    mrs.items = [mk({ ref: '7:1', rol: 'autor', pausado: false })]
    let resolveListado: (v: unknown) => void = () => undefined
    setMrsApi({
      listar: () => new Promise((r) => (resolveListado = r)),
      pausar: vi.fn().mockResolvedValue(undefined),
    } as any)
    const carga = cargarMrs(true)
    await pausar('7:1', true)
    resolveListado({ items: [mk({ ref: '7:1', rol: 'autor', pausado: false })], error: '', actualizado: 0, refrescando: false, disponible: true, habilitado: true, sesiones: {}, version: 2 })
    await carga
    expect(mrs.items[0].pausado).toBe(true)
  })
})


describe('ajustes de la vigilancia', () => {
  it('«Vigilar pipelines» es optimista y vuelve atrás si el backend falla', async () => {
    mrs.vigilar = true
    mrs.vigilados = ['7:1']
    setMrsApi({ vigilar: vi.fn().mockRejectedValue(new Error('red')) } as any)
    expect(await ponerVigilar(false)).toBe(false)
    expect(mrs.vigilar).toBe(true)
    expect(mrs.ajusteErr).not.toBe('')

    const vigilar = vi.fn().mockResolvedValue(undefined)
    setMrsApi({ vigilar } as any)
    expect(await ponerVigilar(false)).toBe(true)
    expect(vigilar).toHaveBeenCalledWith(false)
    expect(mrs.vigilar).toBe(false)
    expect(mrs.vigilados).toEqual([])
    expect(mrs.ajusteErr).toBe('')
  })
})

describe('volver a la vista', () => {
  it('no vuelve a pedir la lista si recién se cargó', async () => {
    const listar = vi.fn().mockResolvedValue({ items: [], error: '', actualizado: 1, refrescando: false, disponible: true, habilitado: true, sesiones: {} })
    setMrsApi({ listar } as any)
    mrsVisible.value = false
    await cargarMrs(true)
    expect(listar).toHaveBeenCalledTimes(1)
    mrsVisible.value = true
    await nextTick()
    expect(listar).toHaveBeenCalledTimes(1)
  })
})

describe('novedades vistas', () => {
  const sinVer = (ref: string, n: number) => mk({ ref, rol: 'autor', necesita: [nec('pipeline', `pipeline:${ref}`)], sin_ver: n } as any)

  beforeEach(() => {
    mrsVisible.value = false
    mrs.habilitado = true
  })

  it('el punto cuenta solo los MRs con algo sin ver', () => {
    mrs.items = [sinVer('7:1', 1), sinVer('7:2', 0)]
    expect(pendientesMrs.value).toBe(1)
  })

  it('al entrar a la vista queda visto en el servidor y el punto se apaga; al salir no vuelve', async () => {
    const vistos = vi.fn().mockResolvedValue(undefined)
    setMrsApi({ vistos } as any)
    mrs.items = [sinVer('7:1', 1)]
    mrsVisible.value = true
    await nextTick()
    expect(vistos).toHaveBeenCalledWith({ '7:1': ['pipeline:7:1'] })
    expect(mrs.items[0].sin_ver).toBe(0)
    mrsVisible.value = false
    await nextTick()
    expect(pendientesMrs.value).toBe(0)
    expect(mrs.items[0].necesita).toHaveLength(1)
  })

  it('una novedad que llega con la vista abierta también queda vista', async () => {
    const vistos = vi.fn().mockResolvedValue(undefined)
    const listar = vi.fn().mockResolvedValue({ items: [{ ...sinVer('7:1', 1) }], error: '', actualizado: 1, refrescando: false, disponible: true, habilitado: true, sesiones: {}, vigilar: true, vigilados: [] })
    setMrsApi({ vistos, listar } as any)
    mrs.items = []
    mrsVisible.value = true
    await nextTick()
    vistos.mockClear()
    await cargarMrs(true)
    expect(vistos).toHaveBeenCalledTimes(1)
  })
})

describe('novedades con la app oculta', () => {
  it('oculta no marca; al volver a la vista sí', async () => {
    const vistos = vi.fn().mockResolvedValue(undefined)
    setMrsApi({ vistos } as any)
    mrs.habilitado = true
    mrs.items = [mk({ ref: '7:1', rol: 'autor', necesita: [nec('pipeline', 'pipeline:7:1')], sin_ver: 1 } as any)]
    vi.stubGlobal('document', { visibilityState: 'hidden', hasFocus: () => false })
    mrsVisible.value = true
    await nextTick()
    expect(vistos).not.toHaveBeenCalled()
    expect(mrs.items[0].sin_ver).toBe(1)
    vi.stubGlobal('document', { visibilityState: 'visible', hasFocus: () => true })
    await reintentarVistos()
    expect(vistos).toHaveBeenCalledWith({ '7:1': ['pipeline:7:1'] })
    expect(mrs.items[0].sin_ver).toBe(0)
    vi.unstubAllGlobals()
    mrsVisible.value = false
  })
})

describe('pedirle a la sesión', () => {
  beforeEach(() => {
    mrs.sesiones = { 'sess-a': '7:1' }
    mrs.busy = null
    mrs.errFila = {}
    mrs.okFila = {}
  })

  it('sesionDeMr encuentra la sesión asociada al MR', () => {
    expect(sesionDeMr('7:1')).toBe('sess-a')
    expect(sesionDeMr('9:9')).toBeNull()
  })

  it('manda el pedido y avisa que salió', async () => {
    const pedirActualizar = vi.fn().mockResolvedValue(undefined)
    setMrsApi({ pedirActualizar, listar: vi.fn(() => new Promise(() => undefined)) } as any)
    expect(await pedirActualizacion('7:1')).toBe(true)
    expect(pedirActualizar).toHaveBeenCalledWith('7:1')
    expect(mrs.okFila['7:1']).toBe('Se lo pedí a la sesión.')
  })

  it('si la sesión no puede, deja el texto del servidor', async () => {
    const { ApiError } = await import('../api/types')
    setMrsApi({ pedirActualizar: vi.fn().mockRejectedValue(new ApiError(409, 'La sesión está trabajando: esperá a que termine.')) } as any)
    expect(await pedirActualizacion('7:1')).toBe(false)
    expect(mrs.errFila['7:1']).toBe('La sesión está trabajando: esperá a que termine.')
    expect(mrs.okFila['7:1']).toBeUndefined()
  })
})



const nec = (tipo: 'pipeline' | 'conflicto' | 'comentario' | 'review' | 'tope', clave: string, texto = 'x') => ({ clave, tipo, texto })
const listado = (items: Mr[]) => ({ items, error: '', actualizado: 1, refrescando: false, disponible: true, habilitado: true, sesiones: {}, vigilar: true, vigilados: [] })

describe('la bandeja', () => {
  beforeEach(() => {
    mrs.items = []
    mrs.filtro = 'todos'
    mrs.busy = null
    mrs.errFila = {}
    mrs.okFila = {}
    mrs.resaltado = null
    mrs.loaded = true
    mrsPin.open = false
    mrsPin.ref = ''
  })

  it('separa necesitan y en camino', () => {
    mrs.items = [
      mk({ ref: '7:1', rol: 'autor', necesita: [nec('pipeline', 'pipeline:9')] }),
      mk({ ref: '7:2', rol: 'autor' }),
      mk({ ref: '7:3', rol: 'autor', pausado: true, necesita: [nec('conflicto', 'conflicto:a')] }),
      mk({ ref: '8:4', rol: 'revisor', necesita: [nec('review', 'review:a')] }),
    ]
    expect(necesitan.value.map((m) => m.ref)).toEqual(['7:1', '8:4'])
    expect(enCamino.value.map((m) => m.ref)).toEqual(['7:2'])
    expect(enPausa.value.map((m) => m.ref)).toEqual(['7:3'])
    mrs.filtro = 'revisor'
    expect(necesitan.value.map((m) => m.ref)).toEqual(['8:4'])
    expect(enCamino.value).toEqual([])
  })

  it('descartar es optimista y vuelve atrás si falla', async () => {
    mrs.items = [mk({ ref: '7:1', rol: 'autor', necesita: [nec('pipeline', 'pipeline:9'), nec('comentario', 'comentario:f')] })]
    let fallar: (e: unknown) => void = () => undefined
    setMrsApi({ descartar: vi.fn(() => new Promise((_, rej) => (fallar = rej))) } as any)
    const p = descartar('7:1', 'pipeline:9')
    expect(mrs.items[0].necesita.map((n) => n.clave)).toEqual(['comentario:f'])
    fallar(new Error('red'))
    expect(await p).toBe(false)
    expect(mrs.items[0].necesita.map((n) => n.clave)).toEqual(['pipeline:9', 'comentario:f'])
    expect(mrs.errFila['7:1']).toBeTruthy()

    const ok = vi.fn().mockResolvedValue(undefined)
    setMrsApi({ descartar: ok } as any)
    expect(await descartar('7:1', 'pipeline:9')).toBe(true)
    expect(ok).toHaveBeenCalledWith('7:1', 'pipeline:9')
    expect(mrs.items[0].necesita.map((n) => n.clave)).toEqual(['comentario:f'])
    expect(mrs.errFila['7:1']).toBeUndefined()
  })

  it('abrirSesion 409 deja el error en la fila', async () => {
    const { ApiError } = await import('../api/types')
    mrs.items = [mk({ ref: '7:1', rol: 'autor' }), mk({ ref: '7:2', rol: 'autor' })]
    setMrsApi({ abrirSesion: vi.fn().mockRejectedValue(new ApiError(409, 'No hay copia local de este repo')) } as any)
    expect(await abrirSesion('7:1')).toBe(false)
    expect(mrs.errFila).toEqual({ '7:1': 'No hay copia local de este repo' })

    setMrsApi({ abrirSesion: vi.fn().mockResolvedValue({ pedido: 'p1' }) } as any)
    expect(await abrirSesion('7:1')).toBe(true)
    expect(mrs.errFila['7:1']).toBeUndefined()
    expect(mrs.okFila['7:1']).toBeTruthy()
  })

  it('irAMr con ref inexistente no rompe', () => {
    mrs.items = [mk({ ref: '7:1', rol: 'autor' })]
    expect(() => irAMr('9:99')).not.toThrow()
    expect(mrs.resaltado).toBeNull()
    expect(mrsRequest.value?.ref).toBe('9:99')
    irAMr('7:1')
    expect(mrs.resaltado).toBe('7:1')
    expect(() => irAMr('nada')).not.toThrow()
    expect(mrs.resaltado).toBe('7:1')
  })

  it('irAMr antes de la primera carga resalta cuando llega el listado', async () => {
    mrs.loaded = false
    irAMr('7:1')
    setMrsApi({ listar: vi.fn().mockResolvedValue(listado([mk({ ref: '7:2', rol: 'autor' })])) } as any)
    await cargarMrs(true)
    expect(mrs.resaltado).toBeNull()
  })

  it('confirmarPin usa ref y sha del ítem', async () => {
    vi.useFakeTimers()
    try {
      mrs.items = [mk({ ref: '7:1', rol: 'autor', sha: 'b'.repeat(40) }), mk({ ref: '7:2', rol: 'autor', sha: 'c'.repeat(40) })]
      const mergear = vi.fn().mockResolvedValue(undefined)
      setMrsApi({ mergear } as any)
      pedirPin('mergear', '7:2')
      expect(mrsPin.open).toBe(true)
      await confirmarPin('1234')
      expect(mergear).toHaveBeenCalledWith('7:2', '1234', 'c'.repeat(40))
      vi.advanceTimersByTime(1200)
      expect(mrs.items.map((m) => m.ref)).toEqual(['7:1'])
      expect(mrsPin.open).toBe(false)

      const { ApiError } = await import('../api/types')
      setMrsApi({ mergear: vi.fn().mockRejectedValue(new ApiError(409, 'El MR cambió desde que lo viste')) } as any)
      pedirPin('mergear', '7:1')
      await confirmarPin('1234')
      expect(mrsPin.error).toBe('El MR cambió desde que lo viste')
      expect(mrsPin.open).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cargarMrs conserva el ítem sin cambios', async () => {
    const a = mk({ ref: '7:1', rol: 'autor', firma: 's|1|' })
    const b = mk({ ref: '7:2', rol: 'autor', firma: 's|1|' })
    mrs.items = [a, b]
    const antesA = mrs.items[0]
    const antesB = mrs.items[1]
    const bNuevo = { ...structuredClone(b), firma: 's|2|', necesita: [nec('comentario', 'comentario:s|2|')] }
    setMrsApi({ listar: vi.fn().mockResolvedValue(listado([structuredClone(a), bNuevo])) } as any)
    await cargarMrs(true)
    expect(mrs.items[0]).toBe(antesA)
    expect(mrs.items[1]).toBe(antesB)
    expect(mrs.items[1].necesita.map((n) => n.clave)).toEqual(['comentario:s|2|'])
  })
})
