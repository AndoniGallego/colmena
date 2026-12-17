import { describe, expect, it } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import { claveGrupoPestanas } from './order'
import { agentesVisibles, direccionDeSalto, proximaQueEspera, sesionDeTarjeta, sesionNDeLaAbierta } from './saltos'

const ag = (sid: string | null, o: Partial<Agent> = {}): Agent =>
  ({ pane_id: `p-${sid}`, session_id: sid, status: 'idle', asks_user: false, termino: false, ...o }) as unknown as Agent
const ws = (id: string, ...tabs: Agent[][]): Workspace =>
  ({ id, number: 1, label: id, tabs: tabs.map((agents, i) => ({ id: `${id}t${i}`, label: 't', agents })) }) as unknown as Workspace

describe('sesionDeTarjeta', () => {
  const lista = [ws('a', [ag('a1'), ag('a2', { termino: true })]), ws('b', [ag('b1')]), ws('c', [])]

  it('tarjeta inexistente: null', () => {
    expect(sesionDeTarjeta(lista, 4)).toBeNull()
    expect(sesionDeTarjeta(lista, 0)).toBeNull()
  })
  it('abre la primera sesión que espera', () => {
    expect(sesionDeTarjeta(lista, 1)).toBe('a2')
  })
  it('sin sesiones que esperan abre la primera', () => {
    expect(sesionDeTarjeta(lista, 2)).toBe('b1')
  })
  it('tarjeta sin sesiones: null', () => {
    expect(sesionDeTarjeta(lista, 3)).toBeNull()
  })
  it('ignora sesiones sin session_id', () => {
    expect(sesionDeTarjeta([ws('x', [ag(null, { termino: true }), ag('x2')])], 1)).toBe('x2')
  })
})

describe('proximaQueEspera', () => {
  const lista = [ws('a', [ag('a1', { asks_user: true })]), ws('b', [ag('b1')]), ws('c', [ag('c1', { status: 'blocked' })])]

  it('ninguna espera: null', () => {
    expect(proximaQueEspera([ws('a', [ag('a1')])], null)).toBeNull()
  })
  it('sin sesión abierta va a la primera que espera', () => {
    expect(proximaQueEspera(lista, null)).toBe('a1')
  })
  it('actual que no espera va a la primera que espera', () => {
    expect(proximaQueEspera(lista, 'b1')).toBe('a1')
  })
  it('actual que espera va a la siguiente', () => {
    expect(proximaQueEspera(lista, 'a1')).toBe('c1')
  })
  it('vuelve al principio tras la última', () => {
    expect(proximaQueEspera(lista, 'c1')).toBe('a1')
  })
  it('si la única que espera es la actual, devuelve esa misma', () => {
    expect(proximaQueEspera([ws('a', [ag('a1', { termino: true })])], 'a1')).toBe('a1')
  })
})

describe('sesionNDeLaAbierta', () => {
  const lista = [ws('a', [ag('a1'), ag('a2')], [ag('a3')]), ws('b', [ag('b1')])]

  it('la sesión N de la tarjeta que contiene la abierta, recorriendo las pestañas en orden', () => {
    expect(sesionNDeLaAbierta(lista, 'a2', 1, {})).toBe('a1')
    expect(sesionNDeLaAbierta(lista, 'a1', 3, {})).toBe('a3')
    expect(sesionNDeLaAbierta(lista, 'b1', 1, {})).toBe('b1')
  })
  it('sesión inexistente en esa tarjeta: null', () => {
    expect(sesionNDeLaAbierta(lista, 'b1', 2, {})).toBeNull()
    expect(sesionNDeLaAbierta(lista, 'a1', 9, {})).toBeNull()
  })
  it('sin sesión abierta o abierta fuera del tablero: undefined (para caer a la tarjeta N)', () => {
    expect(sesionNDeLaAbierta(lista, null, 1, {})).toBeUndefined()
    expect(sesionNDeLaAbierta(lista, 'zzz', 1, {})).toBeUndefined()
  })
  it('respeta el orden manual de las pestañas de la tarjeta', () => {
    const orden = { [claveGrupoPestanas('a', 'at0')]: ['p-a2', 'p-a1'] }
    expect(sesionNDeLaAbierta(lista, 'a1', 1, orden)).toBe('a2')
    expect(agentesVisibles(lista[0]!, orden).map((a) => a.session_id)).toEqual(['a2', 'a1', 'a3'])
  })
})

describe('direccionDeSalto', () => {
  const lista = [ws('a', [ag('a1'), ag('a2')]), ws('b', [ag('b1')])]
  it('1 si la destino está más abajo, -1 si más arriba', () => {
    expect(direccionDeSalto(lista, {}, 'a1', 'b1')).toBe(1)
    expect(direccionDeSalto(lista, {}, 'b1', 'a2')).toBe(-1)
  })
  it('0 sin sesión abierta, si es la misma o si no está en el tablero', () => {
    expect(direccionDeSalto(lista, {}, null, 'a1')).toBe(0)
    expect(direccionDeSalto(lista, {}, 'a1', 'a1')).toBe(0)
    expect(direccionDeSalto(lista, {}, 'a1', 'zz')).toBe(0)
  })
})
