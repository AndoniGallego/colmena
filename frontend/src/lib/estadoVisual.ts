import type { Agent } from '../api/types'
import { t } from '../i18n'

/**
 * Los cuatro estados de una sesión: Trabajando, Te necesita (en rojo si es una traba), Terminó y Quieta; más
 * «Sin agente». Igual que fase.py del back: `termino` lo marca el servidor (estado limpio que todavía no miraste).
 */
export type EstadoVisual = 'necesita' | 'trabada' | 'trabajando' | 'termino' | 'quieta' | 'unknown'

/** Color: los tokens --st-* (danger para la traba). */
export type Tono = 'blocked' | 'danger' | 'working' | 'done' | 'idle' | 'unknown'

export interface Apariencia {
  texto: string
  /** null: un punto en vez de icono. */
  icono: 'warn' | 'check' | null
  tono: Tono
}

export type FilaEstado = Pick<Agent, 'status' | 'asks_user'> &
  Partial<Pick<Agent, 'fondo' | 'traba' | 'termino' | 'subagentes_trabajando' | 'estado' | 'trabajadores'>>

const apariencia = (clave: string, icono: Apariencia['icono'], tono: Tono): Apariencia => ({
  get texto() {
    return t(`compartido.estadoVisual.${clave}`)
  },
  icono,
  tono,
})

/** Mapa único estado → texto, icono y color. Lo usan la fila, la cabecera del grupo y el chat. */
export const ESTADOS: Record<EstadoVisual, Apariencia> = {
  necesita: apariencia('necesita', 'warn', 'blocked'),
  trabada: apariencia('necesita', 'warn', 'danger'),
  trabajando: apariencia('trabajando', null, 'working'),
  termino: apariencia('termino', 'check', 'done'),
  quieta: apariencia('quieta', null, 'idle'),
  unknown: apariencia('unknown', null, 'unknown'),
}

/** Si hay más de uno, gana el que está antes: primero lo que te necesita. */
export const PRIORIDAD: EstadoVisual[] = ['necesita', 'trabada', 'trabajando', 'termino', 'quieta', 'unknown']

export function conAbejas(a: FilaEstado): boolean {
  return (a.fondo?.length ?? 0) > 0 || (a.subagentes_trabajando ?? 0) > 0 || (a.trabajadores ?? []).some((t) => t.estado === 'corriendo')
}

export function estadoDeFila(a: FilaEstado): EstadoVisual {
  if (a.status === 'blocked' || a.asks_user) return 'necesita'
  if (a.traba) return 'trabada'
  if (a.status === 'working' || conAbejas(a)) return 'trabajando'
  if (a.termino) return 'termino'
  if (a.status === 'unknown') return 'unknown'
  return 'quieta'
}

/** Por qué te necesita, para el texto chico; '' si no te necesita. */
export function motivoNecesita(a: FilaEstado): string {
  if (a.status === 'blocked') return t('compartido.motivoNecesita.permiso')
  if (a.asks_user) return t(a.estado?.pide ? 'compartido.motivoNecesita.pide' : 'compartido.motivoNecesita.pregunta')
  if (a.traba) return t('compartido.motivoNecesita.traba')
  return ''
}

/** El estado de un grupo (tarjeta o pestaña): el más urgente; null si está todo quieto. */
export function estadoDeGrupo(estados: readonly EstadoVisual[]): EstadoVisual | null {
  let mejor: EstadoVisual | null = null
  for (const e of estados) if (mejor === null || PRIORIDAD.indexOf(e) < PRIORIDAD.indexOf(mejor)) mejor = e
  return mejor === 'quieta' || mejor === 'unknown' ? null : mejor
}
