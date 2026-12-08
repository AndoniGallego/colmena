import type { Agent, Workspace } from '../api/types'
import { agentNeedsUser, aplicarOrdenPestanas, claveGrupoPestanas, sortAgents } from './order'

/** Las sesiones de una tarjeta en el orden en que se ven (pestañas en orden, dentro de cada una por atención), y al final sus ayudantes. */
function agentesDe(ws: Workspace): Agent[] {
  return [...ws.tabs.flatMap((t) => sortAgents(t.agents)), ...(ws.ayudantes ?? [])].filter((a) => !!a.session_id)
}

/** Tarjeta N (desde 1) del orden visible: su primera sesión que espera al usuario o, si no hay, la primera. */
export function sesionDeTarjeta(visibles: Workspace[], n: number): string | null {
  const ws = visibles[n - 1]
  if (!ws) return null
  const agentes = agentesDe(ws)
  return (agentes.find(agentNeedsUser) ?? agentes[0])?.session_id ?? null
}

/** La siguiente sesión que espera al usuario después de la abierta (con vuelta al principio), o null si ninguna espera. */
export function proximaQueEspera(visibles: Workspace[], actualId: string | null): string | null {
  const esperan = visibles.flatMap(agentesDe).filter(agentNeedsUser).map((a) => a.session_id as string)
  if (!esperan.length) return null
  const i = actualId ? esperan.indexOf(actualId) : -1
  return esperan[(i + 1) % esperan.length]
}

/** Las sesiones de una tarjeta tal como la tarjeta las muestra (pestañas en orden, cada una con su orden manual). */
export function agentesVisibles(ws: Workspace, ordenPestanas: Record<string, string[]>): Agent[] {
  return ws.tabs
    .flatMap((t) => aplicarOrdenPestanas(t.agents, ordenPestanas[claveGrupoPestanas(ws.id, t.id)] ?? []))
    .filter((a) => !!a.session_id)
}

/** La tarjeta que contiene la sesión abierta (también como ayudante colgado), o null si no hay o no está en el tablero. */
export function tarjetaDeSesion(visibles: Workspace[], abiertaId: string | null): Workspace | null {
  if (!abiertaId) return null
  const esLa = (a: Agent) => a.session_id === abiertaId
  return visibles.find((ws) => ws.tabs.some((t) => t.agents.some(esLa)) || !!ws.ayudantes?.some(esLa)) ?? null
}

/**
 * Sesión N (desde 1) de la tarjeta abierta. null si esa tarjeta no tiene N sesiones;
 * undefined si no hay sesión abierta en el tablero (quien llama cae a la tarjeta N).
 */
export function sesionNDeLaAbierta(
  visibles: Workspace[],
  abiertaId: string | null,
  n: number,
  ordenPestanas: Record<string, string[]>,
): string | null | undefined {
  const ws = tarjetaDeSesion(visibles, abiertaId)
  if (!ws) return undefined
  return agentesVisibles(ws, ordenPestanas)[n - 1]?.session_id ?? null
}

/** Hacia dónde queda `hasta` respecto de `desde` en el tablero: 1 más abajo, -1 más arriba, 0 si no se sabe. */
export function direccionDeSalto(
  visibles: Workspace[],
  ordenPestanas: Record<string, string[]>,
  desde: string | null,
  hasta: string,
): -1 | 0 | 1 {
  const orden = visibles.flatMap((ws) => agentesVisibles(ws, ordenPestanas)).map((a) => a.session_id)
  const i = desde ? orden.indexOf(desde) : -1
  const j = orden.indexOf(hasta)
  if (i < 0 || j < 0 || i === j) return 0
  return j > i ? 1 : -1
}
