import type { Agent, AgentDisplayStatus } from '../api/types'
import { estadoEfectivo } from './fondo'

/** Lo que se muestra en el tablero: el estado del agente más "te pregunta". */
export type EstadoVisual = AgentDisplayStatus | 'pregunta'

export interface Apariencia {
  texto: string
  /** null: un punto en vez de icono. */
  icono: 'warn' | 'check' | 'ask' | null
  /** Tono de color (los tokens --st-*). */
  tono: AgentDisplayStatus
}

/** Mapa único estado → texto, icono y color. Lo usan la fila, la cabecera del grupo y el chat. */
export const ESTADOS: Record<EstadoVisual, Apariencia> = {
  blocked: { texto: 'Bloqueado', icono: 'warn', tono: 'blocked' },
  pregunta: { texto: 'Te pregunta', icono: 'ask', tono: 'blocked' },
  working: { texto: 'Trabajando', icono: null, tono: 'working' },
  fondo: { texto: 'En segundo plano', icono: null, tono: 'fondo' },
  done: { texto: 'Terminado', icono: 'check', tono: 'done' },
  idle: { texto: 'En espera', icono: null, tono: 'idle' },
  unknown: { texto: 'Sin agente', icono: null, tono: 'unknown' },
}

/** Si hay más de uno, gana el que está antes: primero lo que te necesita. */
export const PRIORIDAD: EstadoVisual[] = ['blocked', 'pregunta', 'working', 'fondo', 'done', 'idle', 'unknown']

export function estadoDeFila(a: Pick<Agent, 'status' | 'fondo' | 'asks_user'>): EstadoVisual {
  if (a.status === 'blocked') return 'blocked'
  if (a.asks_user) return 'pregunta'
  return estadoEfectivo(a)
}

export function estadoDeGrupo(f: { blocked: boolean; asks: boolean; working: boolean; fondo: boolean }): EstadoVisual | null {
  if (f.blocked) return 'blocked'
  if (f.asks) return 'pregunta'
  if (f.working) return 'working'
  if (f.fondo) return 'fondo'
  return null
}
