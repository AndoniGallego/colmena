import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Api, Board, Diario } from '../api/types'
import type { Puente } from '../lib/notchPuente'
import type { RenglonHoy } from '../lib/notchHoy'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({ haptic: vi.fn() }))

const api = vi.hoisted(() => ({ getDiario: vi.fn(), refrescarDiario: vi.fn() }))

const { boardState, diarioEvent, init } = await import('./app')
// state/notch las carga diferidas con cada tablero: ya cargadas, no quedan colgadas al terminar el archivo.
await Promise.all([import('./notchRespuesta'), import('./notchTarjetas')])
const { modo, setPuente } = await import('./notch')
const { cargarDiario, diario, errorAbrir, falloDiario, refrescarDiario, tocable, tocarRenglon } = await import('./notchHoy')

function diarioDe(over: Partial<Diario> = {}): Diario {
  return {
    dia: '2026-12-15',
    generado: null,
    estado: 'listo',
    fuentes: {},
    hoy: [],
    ayer: [],
    hosts: ['x.atlassian.net'],
    redaccion: 'llm',
    aviso: null,
    ...over,
  }
}

function board(sids: string[]): Board {
  const agents: Agent[] = sids.map((sid, i) => ({
    pane_id: `p${i}`,
    kind: 'claude',
    status: 'idle',
    session_id: sid,
    title: sid,
    doing: '',
    pending: '',
    asks_user: false,
    last_activity: '2026-12-15T10:00:00Z',
  }))
  return {
    updated_at: '2026-12-15T10:00:00Z',
    focused_tab_id: null,
    self_pane_id: null,
    workspaces: [{ id: 'w1', number: 1, label: 'Acme', status: 'idle', tabs: agents.map((agent, i) => ({ id: `t${i}`, label: String(i + 1), agents: [agent] })) }],
    terminales: 'ok',
    conflictos: [],
    caidos: [],
  }
}

function puenteFalso(over: Partial<Puente> = {}) {
  const p = {
    enPrograma: true,
    tamano: vi.fn(),
    forma: vi.fn(),
    arrastrar: vi.fn(),
    abrirColmena: vi.fn(),
    abrirBiblioteca: vi.fn(),
    abrirMr: vi.fn(),
    abrirUrl: vi.fn(),
    aviso: vi.fn(),
    mostrarReunion: vi.fn(),
    ventanaEnNotch: vi.fn(async () => false),
    ...over,
  }
  setPuente(p as Puente)
  return p
}

const r = (over: Partial<RenglonHoy>): RenglonHoy => ({ id: 'r', tipo: 'sesion', texto: 't', ref: null, ...over })

beforeEach(async () => {
  vi.clearAllMocks()
  diario.value = null
  falloDiario.value = false
  modo.value = 'panel'
  api.getDiario.mockResolvedValue(diarioDe({ hoy: [{ id: 'd1', texto: 'seguir', tipo: 'seguir', ref: 's1' }] }))
  api.refrescarDiario.mockResolvedValue(diarioDe({ estado: 'armando' }))
  init({ getDiario: api.getDiario, refrescarDiario: api.refrescarDiario } as unknown as Api)
  boardState.value = { ...boardState.value, board: board(['s1']), connection: 'live' }
  await nextTick()
})

describe('cargarDiario', () => {
  it('trae el diario de hoy', async () => {
    await cargarDiario()
    expect(api.getDiario).toHaveBeenCalledWith()
    expect(diario.value?.hoy[0]?.id).toBe('d1')
    expect(falloDiario.value).toBe(false)
  })

  it('si falla lo dice (no queda como vacío) y conserva el anterior', async () => {
    await cargarDiario()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    api.getDiario.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await cargarDiario()
    expect(falloDiario.value).toBe(true)
    expect(diario.value?.hoy[0]?.id).toBe('d1')
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('cada evento diario lo vuelve a pedir', async () => {
    diarioEvent.value = { version: 9, abrir: false, error: false, n: 1000 }
    await nextTick()
    await Promise.resolve()
    expect(api.getDiario).toHaveBeenCalledTimes(1)
  })

  it('refrescar pide armarlo de nuevo y muestra lo que devuelve', async () => {
    await refrescarDiario()
    expect(api.refrescarDiario).toHaveBeenCalled()
    expect(diario.value?.estado).toBe('armando')
  })
})

describe('tocarRenglon', () => {
  it('sesión o seguir abierta → la abre en Colmena y cierra el panel', async () => {
    const p = puenteFalso()
    await tocarRenglon(r({ tipo: 'seguir', ref: 's1' }))
    expect(p.abrirColmena).toHaveBeenCalledWith('s1')
    expect(modo.value).toBe('cerrado')
  })

  it('sesión que ya no está, o con un ref que no es una sesión → no hace nada', async () => {
    const p = puenteFalso()
    await tocarRenglon(r({ tipo: 'sesion', ref: 'cerrada' }))
    await tocarRenglon(r({ tipo: 'seguir', ref: 'PS9-97' }))
    await tocarRenglon(r({ tipo: 'sesion', ref: null }))
    expect(p.abrirColmena).not.toHaveBeenCalled()
    expect(modo.value).toBe('panel')
  })

  it('si la app no puede abrir el MR o el ticket, se avisa en el notch y el panel no se cierra', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    puenteFalso({ abrirMr: vi.fn(async () => Promise.reject(new Error('app vieja'))), abrirUrl: vi.fn(async () => Promise.reject(new Error('app vieja'))) })
    diario.value = diarioDe()
    await tocarRenglon(r({ tipo: 'mr', ref: 'g/ps9!7' }))
    expect(errorAbrir.value).toBe(true)
    expect(modo.value).toBe('panel')
    errorAbrir.value = false
    await tocarRenglon(r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' }))
    expect(errorAbrir.value).toBe(true)
    expect(modo.value).toBe('panel')
    warn.mockRestore()
  })

  it('el aviso de no pude abrirlo se limpia al cerrar el panel y no vuelve al reabrirlo', async () => {
    errorAbrir.value = true
    modo.value = 'cerrado'
    await nextTick()
    expect(errorAbrir.value).toBe(false)
    errorAbrir.value = true
    modo.value = 'panel'
    await nextTick()
    expect(errorAbrir.value).toBe(false)
  })

  it('si abre bien, el panel se cierra y no queda aviso', async () => {
    puenteFalso({ abrirMr: vi.fn(async () => undefined) })
    errorAbrir.value = true
    await tocarRenglon(r({ tipo: 'mr', ref: 'g/ps9!7' }))
    expect(errorAbrir.value).toBe(false)
    expect(modo.value).not.toBe('panel')
  })

  it('MR → abrirMr del puente', async () => {
    const p = puenteFalso()
    await tocarRenglon(r({ tipo: 'mr', ref: 'g/ps9!7' }))
    expect(p.abrirMr).toHaveBeenCalledWith('g/ps9!7')
  })

  it('ticket → abrirUrl solo si el host está permitido', async () => {
    const p = puenteFalso()
    diario.value = diarioDe()
    await tocarRenglon(r({ tipo: 'ticket', ref: 'A-1', url: 'https://evil.com/A-1' }))
    expect(p.abrirUrl).not.toHaveBeenCalled()
    await tocarRenglon(r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' }))
    expect(p.abrirUrl).toHaveBeenCalledWith('https://x.atlassian.net/browse/A-1')
  })

  it('un ticket con url permitida abre aunque no traiga ref', async () => {
    const p = puenteFalso()
    diario.value = diarioDe()
    await tocarRenglon(r({ tipo: 'ticket', ref: null, url: 'https://x.atlassian.net/browse/A-2' }))
    expect(p.abrirUrl).toHaveBeenCalledWith('https://x.atlassian.net/browse/A-2')
  })

  it('con un puente viejo sin abrirMr/abrirUrl el MR y el ticket no son tocables', async () => {
    puenteFalso({ abrirMr: undefined, abrirUrl: undefined })
    diario.value = diarioDe()
    const mr = r({ tipo: 'mr', ref: 'g/ps9!7' })
    const ticket = r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' })
    expect(tocable(mr)).toBe(false)
    expect(tocable(ticket)).toBe(false)
    await tocarRenglon(mr)
    await tocarRenglon(ticket)
    expect(modo.value).toBe('panel')
  })

  it('con el puente nuevo, MR y ticket son tocables', () => {
    puenteFalso()
    diario.value = diarioDe()
    expect(tocable(r({ tipo: 'mr', ref: 'g/ps9!7' }))).toBe(true)
    expect(tocable(r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' }))).toBe(true)
  })

  it('abrir un MR o un ticket cierra el panel', async () => {
    puenteFalso()
    diario.value = diarioDe()
    await tocarRenglon(r({ tipo: 'mr', ref: 'g/ps9!7' }))
    expect(modo.value).toBe('cerrado')
    modo.value = 'panel'
    await tocarRenglon(r({ tipo: 'ticket', ref: 'A-1', url: 'https://x.atlassian.net/browse/A-1' }))
    expect(modo.value).toBe('cerrado')
  })
})
