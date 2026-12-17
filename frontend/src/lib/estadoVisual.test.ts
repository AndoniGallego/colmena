import { describe, expect, it } from 'vitest'
import type { Agent } from '../api/types'
import { ESTADOS, PRIORIDAD, estadoDeFila, estadoDeGrupo, motivoNecesita, type FilaEstado } from './estadoVisual'

const fila = (extra: Partial<FilaEstado> = {}): FilaEstado => ({ status: 'idle', asks_user: false, ...extra })
const tareaFondo: Agent['fondo'] = [{ id: 't1', tipo: 'agente', texto: 'revisa', desde: 0 }]

describe('cuatro estados (más «Sin agente»)', () => {
  it('cada estado tiene su texto y su color', () => {
    expect(ESTADOS.trabajando).toMatchObject({ texto: 'Trabajando', tono: 'working' })
    expect(ESTADOS.necesita).toMatchObject({ texto: 'Te necesita', tono: 'blocked' })
    expect(ESTADOS.trabada).toMatchObject({ texto: 'Te necesita', tono: 'danger' })
    expect(ESTADOS.termino).toMatchObject({ texto: 'Terminó', tono: 'done' })
    expect(ESTADOS.quieta).toMatchObject({ texto: 'Quieta', tono: 'idle' })
    expect(ESTADOS.unknown).toMatchObject({ texto: 'Sin agente', tono: 'unknown' })
  })

  it('no quedan los estados viejos', () => {
    for (const viejo of ['fondo', 'done', 'idle', 'pregunta', 'blocked', 'working']) expect(ESTADOS).not.toHaveProperty(viejo)
  })

  it('la prioridad pone primero lo que te necesita', () => {
    expect(PRIORIDAD).toEqual(['necesita', 'trabada', 'trabajando', 'termino', 'quieta', 'unknown'])
  })
})

describe('estadoDeFila', () => {
  it('permiso o pregunta: Te necesita, aunque trabaje o tenga abejas', () => {
    expect(estadoDeFila(fila({ status: 'blocked' }))).toBe('necesita')
    expect(estadoDeFila(fila({ status: 'working', asks_user: true }))).toBe('necesita')
    expect(estadoDeFila(fila({ asks_user: true, fondo: tareaFondo }))).toBe('necesita')
  })

  it('una traba también te necesita, en rojo', () => {
    expect(estadoDeFila(fila({ status: 'working', traba: { tipo: 'colgada', desde: 0, detalle: '' } }))).toBe('trabada')
  })

  it('trabajando si Claude o sus abejas corren (ya no hay «En segundo plano»)', () => {
    expect(estadoDeFila(fila({ status: 'working' }))).toBe('trabajando')
    expect(estadoDeFila(fila({ status: 'done', fondo: tareaFondo }))).toBe('trabajando')
    expect(estadoDeFila(fila({ subagentes_trabajando: 2 }))).toBe('trabajando')
    const t = { id: 't', nombre: 'x', ia: 'codex', inicio: 0, fin: null, tipo: 'obrera' }
    expect(estadoDeFila(fila({ trabajadores: [{ ...t, estado: 'corriendo' }] }))).toBe('trabajando')
    expect(estadoDeFila(fila({ trabajadores: [{ ...t, estado: 'ok' }] }))).toBe('quieta')
  })

  it('Terminó solo con la marca del servidor; el fin de turno solo queda Quieta', () => {
    expect(estadoDeFila(fila({ termino: true }))).toBe('termino')
    expect(estadoDeFila(fila({ status: 'done' }))).toBe('quieta')
    expect(estadoDeFila(fila())).toBe('quieta')
  })

  it('sin agente', () => {
    expect(estadoDeFila(fila({ status: 'unknown' }))).toBe('unknown')
  })
})

describe('motivoNecesita: el porqué en texto chico', () => {
  it('permiso, traba, pide del estado o pregunta', () => {
    expect(motivoNecesita(fila({ status: 'blocked' }))).toBe('Espera un permiso')
    expect(motivoNecesita(fila({ status: 'working', traba: { tipo: 'repetida', desde: 0, detalle: '' } }))).toBe('Parece trabada')
    expect(motivoNecesita(fila({ asks_user: true, estado: { pide: '¿Mergeo?' } }))).toBe('Te pide algo')
    expect(motivoNecesita(fila({ asks_user: true }))).toBe('Te pregunta')
    expect(motivoNecesita(fila({ status: 'working' }))).toBe('')
  })
})

describe('estadoDeGrupo: la cabecera usa la misma prioridad', () => {
  it('gana lo más urgente', () => {
    expect(estadoDeGrupo(['trabajando', 'necesita', 'termino'])).toBe('necesita')
    expect(estadoDeGrupo(['quieta', 'termino'])).toBe('termino')
  })

  it('un grupo quieto no muestra estado', () => {
    expect(estadoDeGrupo(['quieta', 'unknown'])).toBeNull()
    expect(estadoDeGrupo([])).toBeNull()
  })
})
