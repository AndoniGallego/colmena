import type { Agent } from '../api/types'
import { t } from '../i18n'
import { esSesionTerminal } from './terminalPropia'

export const NIVELES = ['default', 'acceptEdits', 'auto'] as const
export type Nivel = (typeof NIVELES)[number]

const SUELTOS = new Set(['plan', 'dontAsk'])

export function nivelDe(modo: string | undefined): Nivel | null {
  return (NIVELES as readonly string[]).includes(modo ?? '') ? (modo as Nivel) : null
}

export const etiquetaNivel = (nivel: Nivel): string => t(`compartido.nivel.${nivel}`)
export const ayudaNivel = (nivel: Nivel): string => t(`compartido.nivelAyuda.${nivel}`)

export function etiquetaModo(modo: string | undefined): string | null {
  const nivel = nivelDe(modo)
  if (nivel) return etiquetaNivel(nivel)
  return modo !== undefined && SUELTOS.has(modo) ? t(`compartido.modo.${modo}`) : null
}

/** La píldora de la fila y del notch: Automática es el arranque y no la lleva; solo se ve lo distinto. */
export function etiquetaChipModo(modo: string | undefined): string | null {
  return modo === 'auto' ? null : etiquetaModo(modo)
}

export function puedeCambiarNivel(agent: Agent): boolean {
  return agent.kind === 'claude' && esSesionTerminal(agent.pane_id) && !!agent.session_id
}

export function motivoNoCambiar(agent: Agent): string | null {
  // Igual que el back: solo con la sesión quieta (idle o done).
  if (agent.status === 'idle' || agent.status === 'done') return null
  if (agent.status === 'blocked') return t('compartido.autonomia.responder')
  return t('compartido.autonomia.esperar')
}
