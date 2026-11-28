import type { Agent, AgentDisplayStatus, FondoTarea } from '../api/types'
import { plural } from './formato'

const ROTULO: Record<FondoTarea['tipo'], string> = {
  cursor: 'Cursor',
  agente: 'Un agente',
  comando: 'Un comando',
  workflow: 'Workflow',
}

export function enSegundoPlano(agent: Pick<Agent, 'status' | 'fondo'>): boolean {
  return (agent.status === 'idle' || agent.status === 'done') && (agent.fondo?.length ?? 0) > 0
}

export function estadoEfectivo(agent: Pick<Agent, 'status' | 'fondo'>): AgentDisplayStatus {
  return enSegundoPlano(agent) ? 'fondo' : agent.status
}


/** Píldora del chat: con el turno terminado y trabajo de fondo, la sesión te espera (no está "trabajando"). */
export function pillSesion(
  status: AgentDisplayStatus,
  fondo: FondoTarea[] | undefined,
  subagentesTrabajando: number,
): { status: AgentDisplayStatus; label?: string } {
  if (status !== 'idle' && status !== 'done' && status !== 'fondo') return { status }
  const tareas = fondo ?? []
  const agentes = Math.max(tareas.filter((t) => t.tipo === 'agente').length, subagentesTrabajando)
  const otras = tareas.filter((t) => t.tipo !== 'agente').length
  if (!agentes && !otras) return { status }
  const partes = [
    agentes ? plural(agentes, 'agente', 'agentes') : '',
    otras ? plural(otras, 'tarea', 'tareas') : '',
  ].filter(Boolean)
  return { status: 'fondo', label: `Esperándote · ${partes.join(' y ')} de fondo` }
}

export function rotuloTarea(t: FondoTarea): string {
  return `${ROTULO[t.tipo] ?? 'Tarea'} · ${t.texto}`
}

export function masFondo(cantidad: number): string {
  return cantidad > 1 ? `+${cantidad - 1}` : ''
}

export interface MetaCtx { unread: boolean; pide: boolean; pill: boolean; doing: boolean; mr: boolean; otroKind: boolean; fondo: boolean; traba?: boolean }

export function mostrarMeta(c: MetaCtx): boolean {
  return c.unread || c.pide || c.pill || c.doing || c.mr || c.otroKind || c.fondo || !!c.traba
}
