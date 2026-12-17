import type { Agent, Subagente, TrabajadorAbeja } from '../api/types'
import { t as tr } from '../i18n'
import { hijaTerminada, type NodoHija } from './arbolHijas'
import { estadoDeFila } from './estadoVisual'
import { IAS, nombreIa, type Ia } from './ias'
import { tituloTarjeta } from './cardTitle'

/**
 * Abejas: todo lo que se lanzó desde la reina (la sesión principal de la colmena) a cualquier profundidad, plano:
 * sesiones, trabajadores de fondo (Cursor, Codex, Gemini, Claude), tareas de fondo del transcript y subagentes.
 */
export type EstadoAbeja = 'trabajando' | 'necesita' | 'trabada' | 'fallo' | 'volvio' | 'quieta'
export type TipoAbeja = 'sesion' | 'fondo' | 'subagentes'

export interface Abeja {
  id: string
  tipo: TipoAbeja
  nombre: string
  estado: EstadoAbeja
  /** Qué hace o qué dejó; '' si no se sabe. */
  paso: string
  /** IA o modelo, como chip chico; '' si es Claude de la sesión. */
  ia: string
  /** «La lanzó la abeja «X»» si no la lanzó la reina directo; ''. */
  origen: string
  /** Subagentes agrupados: cuántos. */
  cantidad: number
  /** La sesión abeja, para abrirla o cerrarla. */
  nodo?: NodoHija
}

export interface ResumenAbejas { total: number; trabajando: number; necesitan: number; volvieron: number }

const nombreDeIa = (ia: string): string => (IAS.includes(ia as Ia) ? nombreIa(ia as Ia) : ia)

function estadoTrabajador(t: TrabajadorAbeja): EstadoAbeja {
  if (t.estado === 'corriendo') return 'trabajando'
  if (t.estado === 'ok') return 'volvio'
  if (t.estado === 'cancelado') return 'quieta'
  return 'fallo'
}

function estadoSesion(a: Agent): EstadoAbeja {
  const e = estadoDeFila(a)
  if (e === 'necesita' || e === 'trabada' || e === 'trabajando') return e
  return hijaTerminada(a) ? 'volvio' : 'quieta'
}

const origenDe = (lanzadora: string): string => (lanzadora ? tr('tablero.abejas.origen', { nombre: lanzadora }) : '')

/** Lo que una sesión (la reina o una abeja) lanzó sin ser sesión: trabajadores, tareas de fondo y subagentes. */
function deFondo(a: Agent, origen: string): Abeja[] {
  const out: Abeja[] = []
  for (const t of a.trabajadores ?? []) {
    const revisor = t.tipo === 'revisor'
    out.push({
      id: `t:${t.id}`, tipo: 'fondo', nombre: revisor ? tr('tablero.abejas.revisor') : t.nombre, estado: estadoTrabajador(t),
      paso: '', ia: nombreDeIa(t.ia), origen, cantidad: 1,
    })
  }
  for (const f of a.fondo ?? []) {
    out.push({ id: `f:${a.pane_id}:${f.id}`, tipo: 'fondo', nombre: f.texto, estado: 'trabajando', paso: '', ia: f.tipo === 'cursor' ? 'Cursor' : '', origen, cantidad: 1 })
  }
  // Un subagente lanzado en segundo plano llega dos veces: como tarea de fondo (con su nombre) y en el
  // conteo de subagentes. Queda la tarea con nombre y el conteo suma solo los que no tienen tarea.
  const agentesDeFondo = (a.fondo ?? []).filter((f) => f.tipo === 'agente').length
  const n = Math.max(0, (a.subagentes_trabajando ?? 0) - agentesDeFondo)
  if (n > 0) {
    out.push({ id: `s:${a.pane_id}`, tipo: 'subagentes', nombre: tr('tablero.abejas.subagentes', { n }, n), estado: 'trabajando', paso: '', ia: '', origen, cantidad: n })
  }
  return out
}

/** Si la sesión lanzó algo (sesiones, trabajadores, tareas de fondo o subagentes): entonces es reina de abejas. */
export function tieneAbejas(a: Agent, nodos: readonly NodoHija[]): boolean {
  return nodos.length > 0 || !!a.trabajadores?.length || !!a.fondo?.length || (a.subagentes_trabajando ?? 0) > 0
}

export function abejasDeReina(reina: Agent, nodos: readonly NodoHija[]): Abeja[] {
  const out: Abeja[] = deFondo(reina, '')
  const visitar = (ns: readonly NodoHija[], lanzadora: string) => {
    for (const n of ns) {
      const nombre = tituloTarjeta(n.agent.title, n.agent.doing, n.tabLabel)
      const origen = origenDe(lanzadora)
      const a = n.agent
      const pregunta = estadoDeFila(a) === 'necesita'
      out.push({
        id: `p:${a.pane_id}`, tipo: 'sesion', nombre, estado: estadoSesion(a),
        paso: (pregunta ? a.pending : a.estado?.hizo || a.paso?.texto || a.doing) ?? '', ia: '', origen, cantidad: 1, nodo: n,
      })
      out.push(...deFondo(a, origenDe(nombre)))
      visitar(n.hijas, nombre)
    }
  }
  visitar(nodos, '')
  return out
}

export function abejasDeSubagentes(items: readonly Subagente[]): Abeja[] {
  return items.map((s) => ({
    id: `a:${s.id}`, tipo: 'subagentes' as const, nombre: s.descripcion,
    estado: s.estado === 'trabajando' ? 'trabajando' : s.estado === 'termino' ? 'volvio' : 'quieta',
    paso: s.paso, ia: s.modelo, origen: '', cantidad: 1,
  }))
}

/** Todas volvieron y ninguna falló: la línea se pinta de verde. */
export function volvieronBien(abejas: readonly Abeja[]): boolean {
  return abejas.length > 0 && abejas.every((a) => a.estado === 'volvio')
}

export function resumenAbejas(abejas: readonly Abeja[]): ResumenAbejas {
  const r: ResumenAbejas = { total: 0, trabajando: 0, necesitan: 0, volvieron: 0 }
  for (const a of abejas) {
    r.total += a.cantidad
    if (a.estado === 'trabajando') r.trabajando += a.cantidad
    else if (a.estado === 'necesita' || a.estado === 'trabada') r.necesitan += a.cantidad
    // La que falló también volvió (su fila lo dice en rojo): la reina no te necesita por eso.
    else if (a.estado === 'volvio' || a.estado === 'fallo') r.volvieron += a.cantidad
  }
  return r
}

/** Si la reina está quieta pero una abeja te necesita, el pill lo dice («1 abeja te necesita») en vez de contradecir al tablero. */
export function pillConAbejas<P extends { status: string; label?: string }>(p: P, abejas: readonly Abeja[] | undefined): P {
  if (!abejas || (p.status !== 'quieta' && p.status !== 'termino')) return p
  const n = resumenAbejas(abejas).necesitan
  if (!n) return p
  return { ...p, status: 'necesita', label: tr('tablero.abejas.necesitan', { n }, n) }
}

/** La línea de la reina: «3 abejas trabajando · 1 volvió». */
export function textoAbejas(abejas: readonly Abeja[]): string {
  const r = resumenAbejas(abejas)
  if (r.necesitan) {
    const partes = [tr('tablero.abejas.necesitan', { n: r.necesitan }, r.necesitan)]
    if (r.trabajando) partes.push(tr('tablero.abejas.yTrabajando', { n: r.trabajando }, r.trabajando))
    return partes.join(' · ')
  }
  if (r.trabajando) {
    const partes = [tr('tablero.abejas.trabajando', { n: r.trabajando }, r.trabajando)]
    if (r.volvieron) partes.push(tr('tablero.abejas.volvieron', { n: r.volvieron }, r.volvieron))
    return partes.join(' · ')
  }
  if (r.volvieron === r.total && !abejas.some((a) => a.estado === 'fallo')) return tr('tablero.abejas.todasVolvieron', { n: r.total }, r.total)
  return tr('tablero.abejas.total', { n: r.total }, r.total)
}
