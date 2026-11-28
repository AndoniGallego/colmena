import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { ApiError, type ClosePreview } from '../api/types'

const api = vi.hoisted(() => ({
  previewClose: vi.fn(),
  executeClose: vi.fn(),
  postSesionesViejasRetomar: vi.fn(),
}))
const board = vi.hoisted(() => ({ value: { board: null as unknown } }))

vi.mock('./app', async () => {
  const { shallowRef: sr } = await import('vue')
  board.value = sr({ board: null }) as never
  return {
    ALREADY_DONE: /ya (se )?(mand|ejecut|cerr)/i,
    guardados: {},
    boardState: board.value,
    accionGuardado: vi.fn(),
    previewClose: api.previewClose,
    executeClose: api.executeClose,
    postBorrarCopia: vi.fn(),
    postSesionesViejasRetomar: api.postSesionesViejasRetomar,
  }
})
vi.mock('../motion', () => ({ haptic: vi.fn() }))

const { close, confirmClose, dismissClose, openClose } = await import('./cerrar')
const { avisosAccion, reiniciarAvisosAccion } = await import('./avisoAccion')

const boardRef = board.value as unknown as ReturnType<typeof shallowRef<{ board: unknown }>>
const conTablero = (ids: string[]) => {
  boardRef.value = { board: { workspaces: ids.map((id) => ({ id, tabs: [] })) } }
}

const preview = (over: Partial<ClosePreview> = {}): ClosePreview => ({
  tipo: 'tab',
  target_id: 'g1:t1',
  label: 'tests',
  workspace_label: 'Mi tarjeta',
  cierra_workspace: false,
  tab_count: 1,
  panes: [],
  bloqueantes: [],
  huella: 'h1',
  ...over,
})
const tab = { tipo: 'tab' as const, targetId: 'g1:t1', label: 'tests', tabCount: 1, origen: 'manual' as const, destino: 'Mi tarjeta / tests', porQue: '' }
const ws = { tipo: 'workspace' as const, targetId: 'g1', label: 'Mi tarjeta', tabCount: 1, origen: 'manual' as const, destino: 'Mi tarjeta', porQue: '' }
const claude = (id: string, titulo = 'Una sesión') => ({ session_id: id, cwd: '/r', titulo })
const settle = () => vi.advanceTimersByTimeAsync(0)

async function cerrar(target: typeof tab | typeof ws, sesiones: ReturnType<typeof claude>[] | { session_id: null; cwd: string; titulo: string }[]) {
  api.previewClose.mockResolvedValue(preview({ tipo: target.tipo }))
  api.executeClose.mockResolvedValue({ ok: true, sesiones, event: null })
  openClose(target)
  await settle()
  await confirmClose()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  reiniciarAvisosAccion()
  dismissClose()
  conTablero(['g1'])
  api.postSesionesViejasRetomar.mockImplementation(async () => ({ ok: true, espacio_id: 'g1', sesion_id: 'g1:p9' }))
})
afterEach(() => {
  reiniciarAvisosAccion()
  vi.useRealTimers()
})

describe('Volver a abrir después de cerrar', () => {
  it('aparece solo si se cerró una sesión de Claude conocida', async () => {
    await cerrar(tab, [{ session_id: null, cwd: '/r', titulo: 'shell' }])
    expect(avisosAccion).toHaveLength(0)
    expect(close.phase).toBe('done')
    await cerrar(tab, [])
    expect(avisosAccion).toHaveLength(0)
  })

  it('un aviso "Sesión cerrada" de 10 s con la acción Volver a abrir', async () => {
    await cerrar(tab, [claude('s1')])
    expect(avisosAccion).toHaveLength(1)
    expect(avisosAccion[0].texto).toBe('Sesión cerrada')
    expect(avisosAccion[0].accion?.label).toBe('Volver a abrir')
    await vi.advanceTimersByTimeAsync(9999)
    expect(avisosAccion).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(avisosAccion).toHaveLength(0)
  })

  it('si la tarjeta todavía existe, retoma en esa tarjeta', async () => {
    await cerrar(tab, [claude('s1', 'Revisar pagos')])
    avisosAccion[0].tocar()
    await settle()
    expect(api.postSesionesViejasRetomar).toHaveBeenCalledTimes(1)
    const body = api.postSesionesViejasRetomar.mock.calls[0][0]
    expect(body).toMatchObject({ session_id: 's1', grupo: 'g1', nombre: 'Revisar pagos' })
    expect(body.nombre_tarjeta).toBeUndefined()
  })

  it('si la tarjeta ya no existe, crea una nueva con su nombre', async () => {
    await cerrar(ws, [claude('s1')])
    conTablero([])
    avisosAccion[0].tocar()
    await settle()
    const body = api.postSesionesViejasRetomar.mock.calls[0][0]
    expect(body.grupo).toBeUndefined()
    expect(body.nombre_tarjeta).toBe('Mi tarjeta')
  })

  it('con varias sesiones: un aviso que las retoma todas en una misma tarjeta, cada una con su id', async () => {
    conTablero([])
    api.postSesionesViejasRetomar.mockImplementation(async () => ({ ok: true, espacio_id: 'g7', sesion_id: 'g7:p1' }))
    await cerrar(ws, [claude('s1'), claude('s2')])
    expect(avisosAccion[0].texto).toBe('2 sesiones cerradas')
    avisosAccion[0].tocar()
    await settle()
    const [a, b] = api.postSesionesViejasRetomar.mock.calls.map((c) => c[0])
    expect([a.session_id, b.session_id]).toEqual(['s1', 's2'])
    expect(a.nombre_tarjeta).toBe('Mi tarjeta')
    expect(b.grupo).toBe('g7')
    expect(b.nombre_tarjeta).toBeUndefined()
    expect(a.id).not.toBe(b.id)
  })

  it('cada toque usa un id nuevo', async () => {
    await cerrar(tab, [claude('s1')])
    const hacer = avisosAccion[0].accion!.hacer
    hacer()
    await settle()
    hacer()
    await settle()
    const [a, b] = api.postSesionesViejasRetomar.mock.calls.map((c) => c[0])
    expect(a.id).not.toBe(b.id)
  })

  it('los errores salen en un aviso de texto', async () => {
    await cerrar(tab, [claude('s1')])
    api.postSesionesViejasRetomar.mockRejectedValueOnce(new ApiError(409, 'La sesión ya está abierta'))
    avisosAccion[0].tocar()
    await settle()
    expect(avisosAccion.map((a) => a.texto)).toContain('Esa sesión ya está abierta en el tablero')
    await cerrar(tab, [claude('s2')])
    api.postSesionesViejasRetomar.mockRejectedValueOnce(new ApiError(429, 'tope'))
    avisosAccion[avisosAccion.length - 1].tocar()
    await settle()
    expect(avisosAccion.map((a) => a.texto)).toContain('Llegaste al tope de pestañas por hora')
  })
})
