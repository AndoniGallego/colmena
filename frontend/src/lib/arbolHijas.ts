import type { Agent, AgentStatus, Workspace } from '../api/types'
import { estadoDeFila } from './estadoVisual'

export interface NodoHija {
  agent: Agent
  wsLabel: string
  wsNumber: number
  tabId: string
  tabLabel: string
  hijas: NodoHija[]
}
export interface ArbolTablero {
  workspaces: Workspace[]
  hijasDe: ReadonlyMap<string, NodoHija[]>
  clavesMadres: ReadonlySet<string>
}
export interface ResumenAyudantes { total: number; preguntan: number; terminaron: number }

export function claveMadre(a: Pick<Agent, 'session_id' | 'pane_id'>): string {
  return a.session_id || `pane:${a.pane_id}`
}
function repetidas(filas: readonly Agent[]): Set<Agent> {
  const vistas = new Set<string>()
  const rep = new Set<Agent>()
  for (const f of filas) {
    if (vistas.has(f.pane_id)) rep.add(f)
    else vistas.add(f.pane_id)
  }
  return rep
}

export function resolverMadres(todas: readonly Agent[]): Map<string, string> {
  const rep = repetidas(todas)
  const filas = todas.filter((f) => !rep.has(f))
  const porSesion = new Map<string, Agent[]>()
  const panes = new Set<string>()
  for (const f of filas) {
    panes.add(f.pane_id)
    if (!f.session_id) continue
    const l = porSesion.get(f.session_id)
    if (l) l.push(f)
    else porSesion.set(f.session_id, [f])
  }
  const madres = new Map<string, string>()
  for (const f of filas) {
    const o = f.origen
    if (!o) continue
    let madre: string | undefined
    if (o.session_id) {
      const cand = (porSesion.get(o.session_id) ?? []).filter((c) => c.pane_id !== f.pane_id)
      madre = (cand.find((c) => c.pane_id === o.pane_id) ?? cand[0])?.pane_id
    } else if (o.pane_id && o.pane_id !== f.pane_id && panes.has(o.pane_id)) {
      madre = o.pane_id
    }
    if (madre) madres.set(f.pane_id, madre)
  }
  cortarCiclos(madres)
  return madres
}

function cortarCiclos(madres: Map<string, string>): void {
  const hechos = new Set<string>()
  const enCiclo = new Set<string>()
  for (const inicio of madres.keys()) {
    if (hechos.has(inicio)) continue
    const camino: string[] = []
    const posicion = new Map<string, number>()
    let actual: string | undefined = inicio
    while (actual !== undefined && !hechos.has(actual)) {
      const p = posicion.get(actual)
      if (p !== undefined) {
        for (const n of camino.slice(p)) enCiclo.add(n)
        break
      }
      posicion.set(actual, camino.length)
      camino.push(actual)
      actual = madres.get(actual)
    }
    for (const n of camino) hechos.add(n)
  }
  for (const n of enCiclo) madres.delete(n)
}

export function armarArbol(workspaces: readonly Workspace[]): ArbolTablero {
  const filas = workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents))
  const madres = resolverMadres(filas)
  const rep = repetidas(filas)
  const esHija = (a: Agent) => madres.has(a.pane_id) && !rep.has(a)
  if (madres.size === 0) {
    return { workspaces: [...workspaces], hijasDe: new Map(), clavesMadres: new Set() }
  }

  const nodos = new Map<string, NodoHija>()
  for (const w of workspaces) {
    for (const t of w.tabs) {
      for (const a of t.agents) {
        if (!nodos.has(a.pane_id)) nodos.set(a.pane_id, { agent: a, wsLabel: w.label, wsNumber: w.number, tabId: t.id, tabLabel: t.label, hijas: [] })
      }
    }
  }
  const hijasDe = new Map<string, NodoHija[]>()
  const clavesMadres = new Set<string>()
  for (const f of filas) {
    const madre = esHija(f) ? madres.get(f.pane_id) : undefined
    if (!madre) continue
    const nodo = nodos.get(f.pane_id)!
    const madreNodo = nodos.get(madre)!
    madreNodo.hijas.push(nodo)
    hijasDe.set(madre, madreNodo.hijas)
    clavesMadres.add(claveMadre(madreNodo.agent))
  }

  const salida: Workspace[] = []
  for (const w of workspaces) {
    const tabs = w.tabs.filter((t) => t.agents.length === 0 || t.agents.some((a) => !esHija(a)) || (t.terminales?.length ?? 0) > 0)
      .map((t) => {
        const agents = t.agents.filter((a) => !esHija(a))
        return agents.length === t.agents.length ? t : { ...t, agents }
      })
    if (w.tabs.length > 0 && tabs.length === 0) continue
    const raices = tabs.flatMap((t) => t.agents).filter((a) => !rep.has(a) && hijasDe.has(a.pane_id))
    const ayudantes = raices.flatMap((r) => descendientes(hijasDe.get(r.pane_id)!))
    const sinCambio = tabs.length === w.tabs.length && tabs.every((t, i) => t === w.tabs[i])
    if (sinCambio && ayudantes.length === 0) {
      salida.push(w)
      continue
    }
    const status = sinCambio ? w.status : estadoEspacio(tabs.flatMap((t) => t.agents))
    salida.push({ ...w, tabs, status, ...(ayudantes.length ? { ayudantes } : {}) })
  }
  return { workspaces: salida, hijasDe, clavesMadres }
}

const PRIORIDAD: Record<AgentStatus, number> = { blocked: 4, working: 3, done: 2, idle: 1, unknown: 0 }

/** Igual que _estado_workspace del back: sin las hijas que se fueron, el espacio no hereda su estado. */
function estadoEspacio(filas: readonly Agent[]): AgentStatus {
  let mejor: AgentStatus = 'unknown'
  for (const a of filas) if ((PRIORIDAD[a.status] ?? 0) > PRIORIDAD[mejor]) mejor = a.status
  return mejor
}

/** Para una hija: el pane de la madre de primer nivel y las claves de sus madres, de afuera hacia adentro; null si no es hija. */
export function caminoHastaHija(
  hijasDe: ReadonlyMap<string, readonly NodoHija[]>,
  todas: readonly Agent[],
  pane: string,
): { raiz: string; claves: string[] } | null {
  const padre = new Map<string, string>()
  for (const [m, ns] of hijasDe) for (const n of ns) padre.set(n.agent.pane_id, m)
  if (!padre.has(pane)) return null
  const porPane = new Map<string, Agent>()
  for (const a of todas) if (!porPane.has(a.pane_id)) porPane.set(a.pane_id, a)
  const claves: string[] = []
  let actual = pane
  for (let m = padre.get(actual); m !== undefined; m = padre.get(actual)) {
    const a = porPane.get(m)
    if (a) claves.unshift(claveMadre(a))
    actual = m
  }
  return { raiz: actual, claves }
}

export function descendientes(nodos: readonly NodoHija[]): Agent[] {
  return nodos.flatMap((n) => [n.agent, ...descendientes(n.hijas)])
}

/** Igual que AvisoHija en el back: 'done', o quieta con un bloque estado sin falta ni pide ('done' pasa a 'idle' al verla). */
export function hijaTerminada(a: Pick<Agent, 'status' | 'fondo' | 'asks_user' | 'estado'>): boolean {
  const e = estadoDeFila(a)
  if (e === 'done') return true
  if (e === 'working' || e === 'fondo' || e === 'pregunta' || e === 'blocked') return false
  return !!a.estado && !a.estado.falta && !a.estado.pide
}

export function resumenAyudantes(nodos: readonly NodoHija[]): ResumenAyudantes {
  const r: ResumenAyudantes = { total: 0, preguntan: 0, terminaron: 0 }
  for (const a of descendientes(nodos)) {
    const e = estadoDeFila(a)
    r.total++
    if (e === 'pregunta' || e === 'blocked') r.preguntan++
    else if (hijaTerminada(a)) r.terminaron++
  }
  return r
}
