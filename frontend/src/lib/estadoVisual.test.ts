import { describe, expect, it } from 'vitest'
import type { Agent } from '../api/types'
import { ESTADOS, PRIORIDAD, estadoDeFila, estadoDeGrupo } from './estadoVisual'

type Fila = Pick<Agent, 'status' | 'fondo' | 'asks_user'>
const fila = (extra: Partial<Fila> = {}): Fila => ({ status: 'idle', asks_user: false, ...extra })
const tareaFondo = [{ id: 't1', tipo: 'agente' as const, texto: 'revisa', desde: 0 }]

describe('mapa único de estados', () => {
  it('"Te pregunta" tiene un solo color, icono y texto', () => {
    expect(ESTADOS.pregunta).toEqual({ texto: 'Te pregunta', icono: 'ask', tono: 'blocked' })
  })

  it('bloqueado usa el aviso y se distingue de la pregunta por icono y texto', () => {
    expect(ESTADOS.blocked).toEqual({ texto: 'Bloqueado', icono: 'warn', tono: 'blocked' })
    expect(ESTADOS.pregunta.icono).not.toBe(ESTADOS.blocked.icono)
  })

  it('cada estado tiene su texto', () => {
    expect(ESTADOS.working.texto).toBe('Trabajando')
    expect(ESTADOS.fondo.texto).toBe('En segundo plano')
    expect(ESTADOS.done).toEqual({ texto: 'Terminado', icono: 'check', tono: 'done' })
    expect(ESTADOS.idle.icono).toBeNull()
  })

  it('la prioridad pone primero lo que te necesita', () => {
    expect(PRIORIDAD).toEqual(['blocked', 'pregunta', 'working', 'fondo', 'done', 'idle', 'unknown'])
  })
})

describe('estadoDeFila: un solo estado por fila', () => {
  it('trabajando y con pregunta muestra solo "Te pregunta"', () => {
    expect(estadoDeFila(fila({ status: 'working', asks_user: true }))).toBe('pregunta')
  })

  it('bloqueado y con pregunta muestra solo "Bloqueado"', () => {
    expect(estadoDeFila(fila({ status: 'blocked', asks_user: true }))).toBe('blocked')
  })

  it('en espera con pregunta es "Te pregunta"', () => {
    expect(estadoDeFila(fila({ asks_user: true }))).toBe('pregunta')
  })

  it('terminado con tareas de fondo es segundo plano', () => {
    expect(estadoDeFila(fila({ status: 'done', fondo: tareaFondo }))).toBe('fondo')
  })

  it('sin nada especial queda el estado del agente', () => {
    expect(estadoDeFila(fila({ status: 'working' }))).toBe('working')
    expect(estadoDeFila(fila())).toBe('idle')
  })
})

describe('estadoDeGrupo: la cabecera usa la misma prioridad', () => {
  const sin = { blocked: false, asks: false, working: false, fondo: false }

  it('pregunta gana a trabajando y la cabecera la muestra igual que la fila', () => {
    expect(estadoDeGrupo({ ...sin, asks: true, working: true })).toBe('pregunta')
  })

  it('bloqueado gana a pregunta', () => {
    expect(estadoDeGrupo({ ...sin, blocked: true, asks: true })).toBe('blocked')
  })

  it('trabajando gana a segundo plano', () => {
    expect(estadoDeGrupo({ ...sin, working: true, fondo: true })).toBe('working')
  })

  it('un grupo quieto no muestra estado', () => {
    expect(estadoDeGrupo(sin)).toBeNull()
  })
})
