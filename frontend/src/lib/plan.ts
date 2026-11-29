import type { InjectionKey, Ref } from 'vue'
import { bloquesDeTarjeta, lenientJson } from './bloques'
import { clip } from './formato'

/** Bloque ```plan: Claude lo escribe al empezar y lo reenvía entero (mismo id) al cerrar cada paso; vale el último. */
export const PLAN_LIMITES = { pasos: 12, texto: 100, titulo: 100, id: 40 } as const

export type EstadoPaso = 'pendiente' | 'en_curso' | 'hecho' | 'falla' | 'omitido'
const ESTADOS: readonly string[] = ['pendiente', 'en_curso', 'hecho', 'falla', 'omitido']

export interface PasoPlan {
  texto: string
  estado: EstadoPaso
}

export interface Plan {
  id: string
  titulo: string
  pasos: PasoPlan[]
}

export interface Avance {
  hechos: number
  total: number
  /** Índice del paso en curso (o el primer pendiente); -1 si no queda ninguno. */
  actual: number
  falla: boolean
  completo: boolean
}

const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, PLAN_LIMITES.id)

function estadoDe(v: unknown): EstadoPaso {
  const e = typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : ''
  return ESTADOS.includes(e) ? (e as EstadoPaso) : 'pendiente'
}

export function toPlan(value: unknown): Plan | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  if (!Array.isArray(o.pasos)) return null
  const pasos: PasoPlan[] = []
  for (const raw of o.pasos) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const r = raw as Record<string, unknown>
    const texto = clip(r.texto, PLAN_LIMITES.texto)
    if (!texto) continue
    pasos.push({ texto, estado: estadoDe(r.estado) })
    if (pasos.length === PLAN_LIMITES.pasos) break
  }
  if (!pasos.length) return null
  const titulo = clip(o.titulo, PLAN_LIMITES.titulo)
  const id = (typeof o.id === 'string' && slug(o.id)) || slug(titulo) || 'plan'
  return { id, titulo, pasos }
}

export function avance(p: Plan): Avance {
  const resueltos = p.pasos.filter((s) => s.estado === 'hecho' || s.estado === 'omitido').length
  let actual = p.pasos.findIndex((s) => s.estado === 'en_curso')
  if (actual < 0) actual = p.pasos.findIndex((s) => s.estado === 'pendiente')
  return { hechos: resueltos, total: p.pasos.length, actual, falla: p.pasos.some((s) => s.estado === 'falla'), completo: resueltos === p.pasos.length }
}

export const etiquetaAvance = (a: Avance) => `${a.hechos}/${a.total}`

export const bloquesPlanDe = (text: string): Plan[] =>
  bloquesDeTarjeta(text, ['plan']).flatMap((b) => {
    const p = b.cerrado ? toPlan(lenientJson(text.slice(b.cuerpoInicio, b.cuerpoFin))) : null
    return p ? [p] : []
  })

interface MsgPlan {
  id?: string
  assistant: boolean
  text: string
}

const ultimos = (msgs: Partial<MsgPlan>[]): Map<string, Plan> => {
  const por = new Map<string, Plan>()
  for (const m of msgs) {
    if (!m.assistant || !m.text) continue
    for (const p of bloquesPlanDe(m.text)) por.set(p.id, p)
  }
  return por
}

export const claveDePlan = (p: Plan) => JSON.stringify([p.id, p.titulo, p.pasos])

/** id -> clave de la última versión: una tarjeta cuya clave no coincide es una versión vieja y se pliega. */
export const versionesDePlan = (msgs: Partial<MsgPlan>[]): Map<string, string> =>
  new Map([...ultimos(msgs)].map(([id, p]) => [id, claveDePlan(p)]))

/** El último plan de cada id entre los mensajes de Claude, en orden de aparición; los terminados salen. */
export const vigentesDePlan = (msgs: Partial<MsgPlan>[]): Plan[] => [...ultimos(msgs).values()].filter((p) => !avance(p).completo)

/** Lo que el chat ofrece a sus tarjetas de plan: la clave de la última versión de cada id. */
export const PLAN_ULTIMOS: InjectionKey<Ref<Map<string, string>>> = Symbol('planUltimos')

export const ETIQUETA_ESTADO: Record<EstadoPaso, string> = { pendiente: 'Pendiente', en_curso: 'En curso', hecho: 'Hecho', falla: 'Falló', omitido: 'Omitido' }
