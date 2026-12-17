import { describe, expect, it } from 'vitest'
import type { SesionNotch } from './notchCeldas'
import { elegirDestino, gruposDestino, opcionesDestino } from './notchBarra'

function s(sid: string, over: Partial<SesionNotch> = {}): SesionNotch {
  return {
    pane_id: sid + ':p',
    session_id: sid,
    titulo: sid,
    donde: 'Acme · 1',
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado: 'trabajando',
    motivo: null,
    preguntas: 0,
    desdeMs: null,
    linea: '',
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: '2026-12-15T10:00:00Z',
    hue: 0,
    traba: false,
    ...over,
  }
}

describe('elegirDestino', () => {
  const lista = [
    s('vieja', { estado: 'te-toca', motivo: 'pregunta', desdeMs: 1000, last_activity: '2026-12-15T08:00:00Z' }),
    s('nueva', { estado: 'te-toca', motivo: 'permiso', desdeMs: 5000, last_activity: '2026-12-15T11:00:00Z' }),
    s('reciente', { last_activity: '2026-12-15T12:00:00Z' }),
  ]

  it('la mirada si sigue abierta', () => {
    expect(elegirDestino('reciente', lista)).toBe('reciente')
  })

  it('con la mirada cerrada → la más reciente que no está en Te toca, nunca una te-toca', () => {
    const conTeTocaMasReciente = [...lista, s('otra', { last_activity: '2026-12-15T07:00:00Z' })]
    expect(elegirDestino('cerrada', conTeTocaMasReciente)).toBe('reciente')
    expect(elegirDestino(null, [s('nueva', { estado: 'te-toca', last_activity: '2026-12-15T13:00:00Z' }), s('vieja', { last_activity: '2026-12-15T07:00:00Z' })])).toBe('vieja')
  })

  it('si todas están en Te toca → la de actividad más reciente', () => {
    const todas = [
      s('a', { estado: 'te-toca', desdeMs: 1000, last_activity: '2026-12-15T08:00:00Z' }),
      s('b', { estado: 'te-toca', desdeMs: 5000, last_activity: '2026-12-15T11:00:00Z' }),
    ]
    expect(elegirDestino(null, todas)).toBe('b')
  })

  it('sin te-toca → la de actividad más reciente', () => {
    const sin = [s('a', { last_activity: '2026-12-15T09:00:00Z' }), s('b', { last_activity: '2026-12-15T12:00:00Z' }), s('c', { last_activity: null })]
    expect(elegirDestino('cerrada', sin)).toBe('b')
  })

  it('sin sesiones → null', () => {
    expect(elegirDestino(null, [])).toBeNull()
    expect(elegirDestino('x', [])).toBeNull()
  })
})

describe('opcionesDestino', () => {
  it('te-toca primero (la más vieja arriba), después por actividad', () => {
    const lista = [
      s('a', { last_activity: '2026-12-15T09:00:00Z' }),
      s('t2', { estado: 'te-toca', desdeMs: 5000 }),
      s('b', { estado: 'termino', last_activity: '2026-12-15T12:00:00Z' }),
      s('t1', { estado: 'te-toca', desdeMs: 1000 }),
    ]
    expect(opcionesDestino(lista).map((x) => x.session_id)).toEqual(['t1', 't2', 'b', 'a'])
  })
})

describe('gruposDestino', () => {
  const lista = [
    s('a1', { workspace: 'A', last_activity: '2026-12-15T09:00:00Z' }),
    s('b1', { workspace: 'B', estado: 'te-toca', desdeMs: 1000 }),
    s('a2', { workspace: 'A', last_activity: '2026-12-15T11:00:00Z' }),
    s('a2h', { workspace: 'A', madre: 'a2', last_activity: '2026-12-15T08:00:00Z' }),
    s('c1', { workspace: 'C', last_activity: '2026-12-15T10:00:00Z' }),
  ]

  it('un grupo por workspace, en el orden en que aparece cada uno (te toca primero) y la hija bajo su madre', () => {
    const g = gruposDestino(lista)
    expect(g.map((x) => x.workspace)).toEqual(['B', 'A', 'C'])
    expect(g[1].opciones.map((x) => `${x.nivel}:${x.sesion.session_id}`)).toEqual(['0:a2', '1:a2h', '0:a1'])
  })

  it('opcionesDestino es la lista plana en el mismo orden en que se ve', () => {
    expect(opcionesDestino(lista).map((x) => x.session_id)).toEqual(['b1', 'a2', 'a2h', 'a1', 'c1'])
  })
})
