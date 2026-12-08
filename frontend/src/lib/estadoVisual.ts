import type { Agent, AgentDisplayStatus } from '../api/types'
import { t } from '../i18n'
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
const apariencia = (estado: EstadoVisual, icono: Apariencia['icono'], tono: AgentDisplayStatus): Apariencia => ({
  get texto() {
    return t(`compartido.estadoVisual.${estado}`)
  },
  icono,
  tono,
})

export const ESTADOS: Record<EstadoVisual, Apariencia> = {
  blocked: apariencia('blocked', 'warn', 'blocked'),
  pregunta: apariencia('pregunta', 'ask', 'blocked'),
  working: apariencia('working', null, 'working'),
  fondo: apariencia('fondo', null, 'fondo'),
  done: apariencia('done', 'check', 'done'),
  idle: apariencia('idle', null, 'idle'),
  unknown: apariencia('unknown', null, 'unknown'),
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
