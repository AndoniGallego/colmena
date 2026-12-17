import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type Agent, type Api, type Board } from '../api/types'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({ haptic: vi.fn() }))

const api = vi.hoisted(() => ({ executeMensaje: vi.fn(), getDestinoNotch: vi.fn() }))

const { boardState, init } = await import('./app')
// state/notch las carga diferidas con cada tablero: ya cargadas, no quedan colgadas al terminar el archivo.
await Promise.all([import('./notchRespuesta'), import('./notchTarjetas')])
const { modo } = await import('./notch')
const { pulsarTarjeta } = await import('./notchTarjetas')
const { alAbrirPanel, borradores, cambiarDestino, destino, enfocarBarra, mandarBarra, ponerEnBarra, textoBarra } = await import('./notchBarra')

function ag(pane: string, sid: string, over: Partial<Agent> = {}): Agent {
  return {
    pane_id: pane,
    kind: 'claude',
    status: 'idle',
    session_id: sid,
    title: 'Sesión ' + sid,
    doing: '',
    pending: '',
    asks_user: false,
    last_activity: '2026-12-15T10:00:00Z',
    ...over,
  }
}

function board(agents: Agent[]): Board {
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

async function tablero(...agents: Agent[]) {
  boardState.value = { ...boardState.value, board: board(agents), connection: 'live' }
  await nextTick()
}

beforeEach(async () => {
  vi.clearAllMocks()
  borradores.clear()
  destino.value = null
  modo.value = 'panel'
  api.getDestinoNotch.mockResolvedValue('s1')
  api.executeMensaje.mockResolvedValue({ ok: true, pane_id: 'p1', event: null })
  init({ executeMensaje: api.executeMensaje, getDestinoNotch: api.getDestinoNotch } as unknown as Api)
  await tablero(ag('p1', 's1'), ag('p2', 's2', { last_activity: '2026-12-15T09:00:00Z' }))
})

describe('alAbrirPanel', () => {
  it('pide el destino al backend y lo usa si sigue abierto', async () => {
    await alAbrirPanel()
    expect(api.getDestinoNotch).toHaveBeenCalledTimes(1)
    expect(destino.value).toBe('s1')
  })

  it('sin mirada no elige una sesión con pregunta pendiente aunque sea la más reciente', async () => {
    await tablero(ag('p1', 's1', { status: 'blocked', last_activity: '2026-12-15T12:00:00Z' }), ag('p2', 's2'))
    api.getDestinoNotch.mockResolvedValue(null)
    await alAbrirPanel()
    expect(destino.value).toBe('s2')
  })

  it('lo escrito sin destino pasa al destino que se elige', async () => {
    textoBarra.value = 'escrito antes de tener destino'
    await alAbrirPanel()
    expect(destino.value).toBe('s1')
    expect(textoBarra.value).toBe('escrito antes de tener destino')
    expect(borradores.has('')).toBe(false)
  })

  it('sin mirada o con la mirada cerrada cae a la de actividad más reciente', async () => {
    api.getDestinoNotch.mockResolvedValue('cerrada')
    await alAbrirPanel()
    expect(destino.value).toBe('s1')
  })

  it('si el backend no responde, igual elige un destino y no rompe', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    api.getDestinoNotch.mockRejectedValue(new TypeError('Failed to fetch'))
    await alAbrirPanel()
    expect(destino.value).toBe('s1')
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('mandarBarra', () => {
  it('destino con tarjeta te-toca → pregunta-pendiente, no manda, el texto queda y pulsa la tarjeta', async () => {
    await tablero(ag('p1', 's1', { status: 'blocked' }), ag('p2', 's2'))
    cambiarDestino('s1')
    textoBarra.value = 'hacé esto'
    const antes = pulsarTarjeta.value?.n ?? 0
    const r = await mandarBarra()
    expect(r).toEqual({ tipo: 'pregunta-pendiente', sid: 's1' })
    expect(api.executeMensaje).not.toHaveBeenCalled()
    expect(textoBarra.value).toBe('hacé esto')
    expect(pulsarTarjeta.value).toEqual({ sid: 's1', n: antes + 1 })
  })

  it('a una sesión sin pregunta manda con origen manual, pane y título, y limpia el borrador', async () => {
    cambiarDestino('s2')
    textoBarra.value = '  seguí con eso  '
    const r = await mandarBarra()
    expect(r).toEqual({ tipo: 'enviado', sid: 's2' })
    expect(api.executeMensaje).toHaveBeenCalledWith(
      expect.objectContaining({ pane_id: 'p2', texto: 'seguí con eso', origen: 'manual', destino: 'Sesión s2', id: expect.any(String) }),
    )
    expect(textoBarra.value).toBe('')
  })

  it('error de red y reintento → el mismo id; el texto queda hasta que sale', async () => {
    api.executeMensaje.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    cambiarDestino('s2')
    textoBarra.value = 'hola'
    const r1 = await mandarBarra()
    expect(r1.tipo).toBe('error')
    expect(r1.motivo).toBeTruthy()
    expect(textoBarra.value).toBe('hola')
    const r2 = await mandarBarra()
    expect(r2).toEqual({ tipo: 'enviado', sid: 's2' })
    const [a, b] = api.executeMensaje.mock.calls.map((c) => c[0].id)
    expect(a).toBe(b)
  })

  it('lo editado mientras el envío está en vuelo no se pierde y sale con otro id', async () => {
    let soltar!: (v: unknown) => void
    api.executeMensaje.mockImplementationOnce(() => new Promise((res) => (soltar = res)))
    cambiarDestino('s2')
    textoBarra.value = 'primero'
    const enVuelo = mandarBarra()
    await Promise.resolve()
    textoBarra.value = 'primero y algo más'
    soltar({ ok: true, pane_id: 'p2', event: null })
    expect(await enVuelo).toEqual({ tipo: 'enviado', sid: 's2' })
    expect(textoBarra.value).toBe('primero y algo más')
    await mandarBarra()
    const [a, b] = api.executeMensaje.mock.calls.map((c) => c[0])
    expect(a.texto).toBe('primero')
    expect(b.texto).toBe('primero y algo más')
    expect(a.id).not.toBe(b.id)
  })

  it('un borrador nuevo después de mandar usa otro id', async () => {
    cambiarDestino('s2')
    textoBarra.value = 'uno'
    await mandarBarra()
    textoBarra.value = 'dos'
    await mandarBarra()
    const [a, b] = api.executeMensaje.mock.calls.map((c) => c[0].id)
    expect(a).not.toBe(b)
  })

  it('409 Ya se mandó → enviado', async () => {
    api.executeMensaje.mockRejectedValueOnce(new ApiError(409, 'Ya se mandó'))
    cambiarDestino('s2')
    textoBarra.value = 'hola'
    expect(await mandarBarra()).toEqual({ tipo: 'enviado', sid: 's2' })
    expect(textoBarra.value).toBe('')
  })

  it('otro 409 (espera una aprobación) → error con el motivo y el texto queda', async () => {
    api.executeMensaje.mockRejectedValueOnce(new ApiError(409, 'La sesión espera una aprobación'))
    cambiarDestino('s2')
    textoBarra.value = 'hola'
    expect(await mandarBarra()).toEqual({ tipo: 'error', motivo: 'La sesión espera una aprobación' })
    expect(textoBarra.value).toBe('hola')
  })

  it('sin destino o con el campo vacío no manda', async () => {
    textoBarra.value = 'hola'
    expect(await mandarBarra()).toEqual({ tipo: 'error', motivo: 'sin-destino' })
    cambiarDestino('s2')
    textoBarra.value = '   '
    expect(await mandarBarra()).toEqual({ tipo: 'error', motivo: 'vacio' })
    expect(api.executeMensaje).not.toHaveBeenCalled()
  })
})

describe('borradores', () => {
  it('el borrador sobrevive a cerrar y abrir el panel', async () => {
    await alAbrirPanel()
    textoBarra.value = 'a medio escribir'
    modo.value = 'cerrado'
    await nextTick()
    modo.value = 'panel'
    await alAbrirPanel()
    expect(destino.value).toBe('s1')
    expect(textoBarra.value).toBe('a medio escribir')
  })

  it('cambiar de destino conserva el borrador del anterior', () => {
    cambiarDestino('s1')
    textoBarra.value = 'para s1'
    cambiarDestino('s2')
    expect(textoBarra.value).toBe('')
    textoBarra.value = 'para s2'
    cambiarDestino('s1')
    expect(textoBarra.value).toBe('para s1')
    cambiarDestino('s2')
    expect(textoBarra.value).toBe('para s2')
  })

  it('ponerEnBarra cambia el destino, deja el texto y lleva el cursor a la barra', () => {
    const antes = enfocarBarra.value
    ponerEnBarra('s2', 'lo que escribí en la tarjeta')
    expect(destino.value).toBe('s2')
    expect(textoBarra.value).toBe('lo que escribí en la tarjeta')
    expect(enfocarBarra.value).toBe(antes + 1)
  })

  it('ponerEnBarra no pisa lo que ya había para esa sesión', () => {
    cambiarDestino('s2')
    textoBarra.value = 'antes'
    ponerEnBarra('s2', 'después')
    expect(textoBarra.value).toBe('antes\ndespués')
  })
})
