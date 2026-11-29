import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Agent, type Api, type Aviso, type AvisosPage, type Board } from '../api/types'
import { normalizeDialog } from '../lib/dialogo'

vi.hoisted(() => {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    screen: { availWidth: 800, availHeight: 600 },
  })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({
  isSoft: () => true,
  haptic: vi.fn(),
  gsap: { set() {}, to() {}, fromTo() {}, killTweensOf() {} },
}))

const getAvisos = vi.hoisted(() => vi.fn<Api['getAvisos']>())
const marcarAvisosDe = vi.hoisted(() => vi.fn<Api['marcarAvisosDe']>())
const getDialog = vi.hoisted(() => vi.fn())
const answerDialog = vi.hoisted(() => vi.fn())

const { auth, avisoEvent, avisosLeidosEvent, boardState, init } = await import('./app')
const { enviadas, modo, setPuente } = await import('./notch')
const { iniciarAvisosNotch, _resetIniciar } = await import('./notchAvisos')
const { iniciarToastAvisos, _resetToastAvisos, alAccionToast, recibirAccionToast } = await import('./toastAvisos')
const { ESCALAR_MS } = await import('../lib/toastAvisos')
const { activa, filas, retenerRespuestaAviso } = await import('./notchRespuesta')
const { resetDialog } = await import('./dialogo')

const permiso = (huella: string) =>
  normalizeDialog({
    tipo: 'permiso',
    huella,
    pane_id: 'p1',
    permiso: { herramienta: 'Bash', detalle: 'ls', descripcion: '', completo: true, opciones: ['si', 'no'], regla: '', mas_en_terminal: false },
  })
const huellas: Record<string, string> = { s1: 'h1', s2: 'h2' }

const aviso = (id: number, kind: Aviso['kind'], over: Partial<Aviso> = {}): Aviso => ({
  id,
  ts: id,
  kind,
  titulo: `t${id}`,
  cuerpo: `c${id}`,
  session_id: 's1',
  pane_id: 'p1',
  fecha: '',
  mr: '',
  tag: `tag${id}`,
  entregado: true,
  leido: false,
  motivo: '',
  ...over,
})

const page = (items: Aviso[]): AvisosPage => ({ items, hayMas: false, noLeidos: 0, leidosHasta: 0 })

function ag(over: Partial<Agent> = {}): Agent {
  return {
    pane_id: 'p1',
    kind: 'claude',
    status: 'blocked',
    session_id: 's1',
    title: 't',
    doing: '',
    pending: '',
    asks_user: true,
    last_activity: new Date().toISOString(),
    ...over,
  }
}

function board(agents: Agent[]): Board {
  return {
    updated_at: new Date().toISOString(),
    focused_tab_id: null,
    self_pane_id: null,
    workspaces: [{ id: 'w1', number: 1, label: 'Acme', status: 'idle', tabs: agents.map((agent, i) => ({ id: `t${i}`, label: '1', agents: [agent] })) }],
    terminales: 'ok',
    conflictos: [],
    caidos: [],
  }
}

const toastMostrar = vi.fn()
const toastQuitar = vi.fn()
const toastLimpiar = vi.fn()
const toastAcuse = vi.fn()
const abrirColmena = vi.fn()
const tick = () => vi.advanceTimersByTimeAsync(0)

async function llegaAviso(a: Aviso): Promise<void> {
  getAvisos.mockResolvedValueOnce(page([])).mockResolvedValueOnce(page([a]))
  auth.value = 'ready'
  await tick()
  avisoEvent.value = { id: a.id, n: (avisoEvent.value?.n ?? 0) + 1 }
  await tick()
  await tick()
}

async function llegaOtro(a: Aviso, previos: Aviso[]): Promise<void> {
  getAvisos.mockResolvedValueOnce(page([a, ...previos]))
  avisoEvent.value = { id: a.id, n: (avisoEvent.value?.n ?? 0) + 1 }
  await tick()
  await tick()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  init({ getAvisos, marcarAvisosDe, marcarAvisosLeidos: vi.fn(async () => 0), getDialog, answerDialog } as unknown as Api)
  activa.value = null
  resetDialog(null)
  enviadas.clear()
  retenerRespuestaAviso.value = false
  for (const k of Object.keys(filas)) delete filas[k]
  getDialog.mockResolvedValue(null)
  marcarAvisosDe.mockResolvedValue(0)
  auth.value = 'checking'
  modo.value = 'cerrado'
  boardState.value = { ...boardState.value, board: board([ag()]), connection: 'live' }
  setPuente({
    enPrograma: true,
    tamano: vi.fn(),
    forma: vi.fn(),
    arrastrar: vi.fn(),
    abrirColmena,
    abrirBiblioteca: vi.fn(),
    aviso: vi.fn(),
    mostrarReunion: vi.fn(),
    ventanaEnNotch: vi.fn(async () => false),
    toastMostrar,
    toastQuitar,
    toastLimpiar,
    toastAcuse,
  })
  _resetIniciar()
  _resetToastAvisos()
  iniciarAvisosNotch({ sonar: vi.fn() })
  iniciarToastAvisos()
})

describe('state/toastAvisos', () => {
  it('al cargar el notch borra los toasts que quedaron de antes: no hay quien los atienda', () => {
    expect(toastLimpiar).toHaveBeenCalledTimes(1)
  })

  it('un aviso sin atender sale como toast a los 20 s, no antes', async () => {
    await llegaAviso(aviso(8, 'blocked'))
    await vi.advanceTimersByTimeAsync(ESCALAR_MS - 100)
    expect(toastMostrar).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ aviso_id: 8, kind: 'blocked', sid: 's1' }))
  })

  it('si la sesión ya no espera antes de los 20 s, no sale', async () => {
    await llegaAviso(aviso(8, 'asks'))
    boardState.value = { ...boardState.value, board: board([ag({ status: 'working', asks_user: false })]) }
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).not.toHaveBeenCalled()
  })

  it('Terminó no sale como toast', async () => {
    await llegaAviso(aviso(8, 'done'))
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).not.toHaveBeenCalled()
  })

  it('se quita al leerse el aviso o al dejar de esperar la sesión', async () => {
    await llegaAviso(aviso(8, 'blocked'))
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).toHaveBeenCalledTimes(1)
    avisosLeidosEvent.value = { tags: ['tag8'], n: 1 }
    await tick()
    expect(toastQuitar).toHaveBeenCalledWith('s1')
  })

  it('un clic vencido abre la sesión en vez de resolver', async () => {
    await alAccionToast({ accion: 'aprobar', aviso_id: 8, sid: 's1', ref: 'vieja' })
    expect(abrirColmena).toHaveBeenCalledWith('s1')
    expect(marcarAvisosDe).not.toHaveBeenCalled()
  })

  it('con dos sesiones esperando, cada toast trae su botón y no se toca la sesión del panel', async () => {
    boardState.value = { ...boardState.value, board: board([ag(), ag({ pane_id: 'p2', session_id: 's2' })]) }
    getDialog.mockImplementation(async (sid: string) => permiso(huellas[sid]))
    const a8 = aviso(8, 'blocked')
    await llegaAviso(a8)
    await llegaOtro(aviso(9, 'blocked', { session_id: 's2', pane_id: 'p2', tag: 'tag9' }), [a8])
    const antes = activa.value
    expect(antes).toBe('s1')
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(activa.value).toBe(antes)
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ sid: 's1', aprobar: true, ref: 'h1' }))
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ sid: 's2', aprobar: true, ref: 'h2' }))
  })

  it('con el panel abierto en otra sesión, el toast sale con botones y el panel sigue donde estaba', async () => {
    boardState.value = { ...boardState.value, board: board([ag(), ag({ pane_id: 'p2', session_id: 's2' })]) }
    await tick()
    activa.value = 's2'
    getDialog.mockImplementation(async (sid: string) => permiso(huellas[sid] ?? 'otra'))
    await llegaAviso(aviso(8, 'blocked'))
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(activa.value).toBe('s2')
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ sid: 's1', aprobar: true, ref: 'h1' }))
  })

  it('aprobar desde el toast un permiso vigente lo contesta y deja el panel donde estaba', async () => {
    boardState.value = { ...boardState.value, board: board([ag(), ag({ pane_id: 'p2', session_id: 's2' })]) }
    await tick()
    activa.value = 's2'
    getDialog.mockImplementation(async (sid: string) => permiso(huellas[sid] ?? 'otra'))
    answerDialog.mockResolvedValue({ ok: true, interrumpida: false })
    await alAccionToast({ accion: 'aprobar', aviso_id: 8, sid: 's1', ref: 'h1' })
    expect(answerDialog).toHaveBeenCalledWith(expect.objectContaining({ permiso: 'si' }))
    expect(abrirColmena).not.toHaveBeenCalled()
    expect(marcarAvisosDe).toHaveBeenCalledWith({ session_id: 's1' })
    expect(activa.value).toBe('s2')
  })

  it('si la respuesta falla, el toast queda, el aviso no se marca y se abre la sesión', async () => {
    getDialog.mockImplementation(async (sid: string) => permiso(huellas[sid] ?? 'otra'))
    await llegaAviso(aviso(8, 'blocked'))
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ sid: 's1', ref: 'h1' }))
    answerDialog.mockRejectedValue(new ApiError(409, 'cambió'))
    await alAccionToast({ accion: 'aprobar', aviso_id: 8, sid: 's1', ref: 'h1' })
    expect(answerDialog).toHaveBeenCalled()
    expect(toastQuitar).not.toHaveBeenCalled()
    expect(marcarAvisosDe).not.toHaveBeenCalled()
    expect(abrirColmena).toHaveBeenCalledWith('s1')
  })

  it('si estaba escribiendo en esa sesión, el toast se reprograma en vez de perderse', async () => {
    await llegaAviso(aviso(8, 'blocked'))
    expect(activa.value).toBe('s1')
    retenerRespuestaAviso.value = true
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).not.toHaveBeenCalled()
    retenerRespuestaAviso.value = false
    await vi.advanceTimersByTimeAsync(ESCALAR_MS + 100)
    expect(toastMostrar).toHaveBeenCalledWith(expect.objectContaining({ aviso_id: 8, sid: 's1' }))
  })

  it('al recibir un clic del toast acusa recibo enseguida; uno que no entiende no lo acusa y la app abre la sesión', async () => {
    recibirAccionToast({ accion: 'aprobar', aviso_id: 8, sid: 's1', ref: 'vieja' })
    expect(toastAcuse).toHaveBeenCalledTimes(1)
    await tick()
    expect(abrirColmena).toHaveBeenCalledWith('s1')
    recibirAccionToast({ basura: true })
    expect(toastAcuse).toHaveBeenCalledTimes(1)
  })
})
