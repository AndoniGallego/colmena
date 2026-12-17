import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Api, Board } from '../api/types'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({ haptic: vi.fn() }))

const { boardState, diarioEvent, init } = await import('./app')
// state/notch las carga diferidas con cada tablero: ya cargadas, no quedan colgadas al terminar el archivo.
await Promise.all([import('./notchRespuesta'), import('./notchTarjetas')])
const { abrirColmena, abrirSesion, alternarPanel, ayerAbierto, BUEN_DIA_MS, buenDia, modo, setPuente } = await import('./notch')

const NOW = Date.parse('2026-11-04T18:00:00Z')
const hace = (min: number) => new Date(NOW - min * 60_000).toISOString()

function ag(pane: string, sid: string, over: Partial<Agent> = {}): Agent {
  return {
    pane_id: pane,
    kind: 'claude',
    status: 'idle',
    session_id: sid,
    title: 't-' + pane,
    doing: '',
    pending: '',
    asks_user: false,
    last_activity: hace(30),
    ...over,
  }
}

function board(agents: Agent[], over: Partial<Board> = {}): Board {
  return {
    updated_at: hace(0),
    focused_tab_id: null,
    self_pane_id: null,
    workspaces: [
      {
        id: 'w1',
        number: 1,
        label: 'Acme',
        status: 'idle',
        tabs: agents.map((agent, i) => ({
          id: `t${i}`,
          label: String(i + 1),
          agents: [agent],
        })),
      },
    ],
    terminales: 'ok',
    conflictos: [],
    caidos: [],
    ...over,
  }
}

beforeEach(() => {
  modo.value = 'cerrado'
  boardState.value = { ...boardState.value, board: null, connection: 'live' }
})

describe('state/notch', () => {
  it('el enjambre sigue al tablero y cada sesión conserva su lugar', async () => {
    const { abejas } = await import('./notchEnjambre')
    boardState.value = {
      ...boardState.value,
      board: board([ag('p1', 's1', { status: 'blocked' }), ag('p2', 's2', { status: 'working' })]),
    }
    await nextTick()
    const antes = abejas.value.map((b) => [b.lugar, b.pane_id])
    boardState.value = {
      ...boardState.value,
      board: board([ag('p2', 's2', { status: 'blocked' }), ag('p1', 's1')]),
    }
    await nextTick()
    expect(abejas.value.map((b) => [b.lugar, b.pane_id])).toEqual(antes)
    expect(abejas.value.find((b) => b.pane_id === 'p2')?.estado).toBe('te-toca')
  })

  it('abrir una sesión pasa por el puente', () => {
    const p = { enPrograma: true, tamano: vi.fn(), forma: vi.fn(), arrastrar: vi.fn(), abrirColmena: vi.fn(), abrirBiblioteca: vi.fn(), aviso: vi.fn(), mostrarReunion: vi.fn(), ventanaEnNotch: vi.fn(async () => false) }
    setPuente(p)
    abrirSesion('s1')
    abrirColmena()
    expect(p.abrirColmena.mock.calls).toEqual([['s1'], [null]])
  })

  it('abrir sesión con panel abierto colapsa el notch', () => {
    const p = { enPrograma: true, tamano: vi.fn(), forma: vi.fn(), arrastrar: vi.fn(), abrirColmena: vi.fn(), abrirBiblioteca: vi.fn(), aviso: vi.fn(), mostrarReunion: vi.fn(), ventanaEnNotch: vi.fn(async () => false) }
    setPuente(p)
    modo.value = 'panel'
    abrirSesion('s1')
    expect(modo.value).toBe('cerrado')
    expect(p.abrirColmena).toHaveBeenCalledWith('s1')
  })

  it('abrir Colmena con panel abierto colapsa el notch', () => {
    const p = { enPrograma: true, tamano: vi.fn(), forma: vi.fn(), arrastrar: vi.fn(), abrirColmena: vi.fn(), abrirBiblioteca: vi.fn(), aviso: vi.fn(), mostrarReunion: vi.fn(), ventanaEnNotch: vi.fn(async () => false) }
    setPuente(p)
    modo.value = 'panel'
    abrirColmena()
    expect(modo.value).toBe('cerrado')
    expect(p.abrirColmena).toHaveBeenCalledWith(null)
  })

  it('abrir Colmena con aviso visible no cierra el aviso', () => {
    const p = { enPrograma: true, tamano: vi.fn(), forma: vi.fn(), arrastrar: vi.fn(), abrirColmena: vi.fn(), abrirBiblioteca: vi.fn(), aviso: vi.fn(), mostrarReunion: vi.fn(), ventanaEnNotch: vi.fn(async () => false) }
    setPuente(p)
    modo.value = 'aviso'
    abrirColmena()
    expect(modo.value).toBe('aviso')
    expect(p.abrirColmena).toHaveBeenCalledWith(null)
  })

  it('alternar abre y cierra el panel', () => {
    alternarPanel()
    expect(modo.value).toBe('panel')
    alternarPanel()
    expect(modo.value).toBe('cerrado')
  })

})

describe('Buen día', () => {
  const confirmar = vi.fn(async () => undefined)
  let n = 0
  const evento = async (abrir: boolean) => {
    diarioEvent.value = { version: ++n, abrir, error: false, n }
    await nextTick()
  }

  beforeEach(() => {
    vi.useRealTimers()
    confirmar.mockClear()
    buenDia.value = false
    ayerAbierto.value = false
    init({ confirmarBuenDia: confirmar } as unknown as Api)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('con abrir y el notch cerrado abre el panel con el Buen día y Ayer desplegado, y lo confirma', async () => {
    await evento(true)
    expect(modo.value).toBe('panel')
    expect(buenDia.value).toBe(true)
    expect(ayerAbierto.value).toBe(true)
    expect(confirmar).toHaveBeenCalledTimes(1)
  })

  it('un evento diario sin abrir no abre nada', async () => {
    await evento(false)
    expect(modo.value).toBe('cerrado')
    expect(buenDia.value).toBe(false)
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('con el panel ya abierto lo muestra en el lugar, sin cambiar de modo, y lo confirma', async () => {
    modo.value = 'panel'
    await nextTick()
    await evento(true)
    expect(modo.value).toBe('panel')
    expect(buenDia.value).toBe(true)
    expect(ayerAbierto.value).toBe(true)
    expect(confirmar).toHaveBeenCalledTimes(1)
  })

  it('en otro modo espera a que vuelva a cerrado para abrir, y recién ahí confirma', async () => {
    modo.value = 'reunion'
    await nextTick()
    await evento(true)
    expect(modo.value).toBe('reunion')
    expect(confirmar).not.toHaveBeenCalled()
    modo.value = 'cerrado'
    await nextTick()
    expect(modo.value).toBe('panel')
    expect(buenDia.value).toBe(true)
    expect(confirmar).toHaveBeenCalledTimes(1)
  })

  it(`a los BUEN_DIA_MS el Buen día se va y el panel sigue`, async () => {
    // Solo los timers: las cargas diferidas de módulos de los tests de arriba siguen su curso.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await evento(true)
    expect(buenDia.value).toBe(true)
    vi.advanceTimersByTime(BUEN_DIA_MS - 1)
    expect(buenDia.value).toBe(true)
    vi.advanceTimersByTime(1)
    expect(buenDia.value).toBe(false)
    expect(modo.value).toBe('panel')
  })

  it('si Ando abre el panel mientras espera, se muestra ahí y se confirma', async () => {
    modo.value = 'reunion'
    await nextTick()
    await evento(true)
    modo.value = 'panel'
    await nextTick()
    expect(buenDia.value).toBe(true)
    expect(ayerAbierto.value).toBe(true)
    expect(confirmar).toHaveBeenCalledTimes(1)
  })

  it('al cerrar el panel, Ayer vuelve a plegarse', async () => {
    await evento(true)
    modo.value = 'cerrado'
    await nextTick()
    expect(ayerAbierto.value).toBe(false)
  })
})
