import type { Agent } from '../api/types'
import { t } from '../i18n'
import { esSesionTerminal } from './terminalPropia'

const MODOS = new Set(['default', 'plan', 'acceptEdits', 'dontAsk'])

export function etiquetaModo(modo: string | undefined): string | null {
  return modo !== undefined && MODOS.has(modo) ? t(`compartido.modo.${modo}`) : null
}

export function puedePasarAAuto(agent: Agent): boolean {
  return etiquetaModo(agent.modo) !== null && agent.kind === 'claude' && esSesionTerminal(agent.pane_id) && !!agent.session_id
}
