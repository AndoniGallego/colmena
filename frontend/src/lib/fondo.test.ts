import { describe, expect, it } from 'vitest'
import { enSegundoPlano, estadoEfectivo, masFondo, mostrarMeta, pillSesion, rotuloTarea } from './fondo'
import type { Agent } from '../api/types'

const base = (status: Agent['status'], fondo: Agent['fondo'] = []): Agent => ({
  pane_id: 'p1',
  kind: 'claude',
  status,
  session_id: 's1',
  title: '',
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  fondo,
})

describe('fondo', () => {
  it('solo idle o done con tareas cuentan como segundo plano', () => {
    const t = [{ id: '1', tipo: 'cursor' as const, texto: 'x', desde: 1 }]
    expect(enSegundoPlano(base('working', t))).toBe(false)
    expect(enSegundoPlano(base('idle', t))).toBe(true)
    expect(estadoEfectivo(base('done', t))).toBe('fondo')
  })

  it('rótulo y contador', () => {
    expect(rotuloTarea({ id: '1', tipo: 'agente', texto: 'auditoría', desde: 1 })).toBe('Un agente · auditoría')
    expect(masFondo(3)).toBe('+2')
    expect(masFondo(1)).toBe('')
  })
})

describe('mostrarMeta', () => {
  const nada = { unread: false, pide: false, pill: false, doing: false, mr: false, otroKind: false, fondo: false }
  it('no muestra la fila si no hay nada', () => {
    expect(mostrarMeta(nada)).toBe(false)
  })
  it('muestra la fila con una tarea en segundo plano aunque la píldora esté oculta', () => {
    expect(mostrarMeta({ ...nada, fondo: true })).toBe(true)
  })
  it('muestra la fila con cualquiera de los otros datos', () => {
    for (const k of ['unread', 'pide', 'pill', 'doing', 'mr', 'otroKind'] as const) expect(mostrarMeta({ ...nada, [k]: true })).toBe(true)
  })
})

describe('pillSesion', () => {
  const ag = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, tipo: 'agente' as const, texto: 'x', desde: 0 }))
  const cmd = { id: 'c', tipo: 'comando' as const, texto: 'npm test', desde: 0 }

  it('turno terminado con agentes de fondo: te espera', () => {
    expect(pillSesion('done', ag(2), 0)).toEqual({ status: 'fondo', label: 'Esperándote · 2 agentes de fondo' })
    expect(pillSesion('idle', ag(1), 0)).toEqual({ status: 'fondo', label: 'Esperándote · 1 agente de fondo' })
  })

  it('cuenta los subagentes que la tira ve trabajando si son más', () => {
    expect(pillSesion('done', [], 2)).toEqual({ status: 'fondo', label: 'Esperándote · 2 agentes de fondo' })
    expect(pillSesion('fondo', ag(1), 3).label).toBe('Esperándote · 3 agentes de fondo')
  })

  it('otras tareas de fondo se cuentan aparte', () => {
    expect(pillSesion('fondo', [cmd], 0).label).toBe('Esperándote · 1 tarea de fondo')
    expect(pillSesion('fondo', [...ag(2), cmd], 0).label).toBe('Esperándote · 2 agentes y 1 tarea de fondo')
  })

  it('trabajando o bloqueada no cambia, aunque haya agentes', () => {
    expect(pillSesion('working', ag(2), 2)).toEqual({ status: 'working' })
    expect(pillSesion('blocked', ag(2), 2)).toEqual({ status: 'blocked' })
  })

  it('sin nada de fondo queda el estado tal cual', () => {
    expect(pillSesion('done', [], 0)).toEqual({ status: 'done' })
    expect(pillSesion('idle', undefined, 0)).toEqual({ status: 'idle' })
  })
})
