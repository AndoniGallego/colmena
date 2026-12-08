import { esObjeto, INVALIDO, lista, opcional, requerido } from './tablerosComun'

/** Bloque ```timeline: hitos en orden, con fecha o etiqueta libre y estado. */
export const TIMELINE_LIMITES = { hitos: 20, titulo: 100, texto: 120, fecha: 40, detalle: 200 } as const

export type EstadoHito = 'hecho' | 'en_curso' | 'pendiente'
export const ESTADOS_HITO: readonly EstadoHito[] = ['hecho', 'en_curso', 'pendiente']

export interface Hito {
  texto: string
  estado: EstadoHito
  fecha?: string
  detalle?: string
}

export interface Timeline {
  titulo?: string
  hitos: Hito[]
}

function estadoDe(v: unknown): EstadoHito | null {
  if (v === undefined || v === null) return 'pendiente'
  if (typeof v !== 'string') return null
  const e = v.trim().toLowerCase().replace(/[\s-]+/g, '_')
  return (ESTADOS_HITO as readonly string[]).includes(e) ? (e as EstadoHito) : null
}

function toHito(v: unknown): Hito | null {
  if (!esObjeto(v)) return null
  const texto = requerido(v.texto, TIMELINE_LIMITES.texto)
  const fecha = opcional(v.fecha, TIMELINE_LIMITES.fecha)
  const detalle = opcional(v.detalle, TIMELINE_LIMITES.detalle)
  const estado = estadoDe(v.estado)
  if (texto === INVALIDO || fecha === INVALIDO || detalle === INVALIDO || !estado) return null
  const h: Hito = fecha ? { fecha, texto, estado } : { texto, estado }
  if (detalle) h.detalle = detalle
  return h
}

export function toTimeline(value: unknown): Timeline | null {
  if (!esObjeto(value)) return null
  const titulo = opcional(value.titulo, TIMELINE_LIMITES.titulo)
  const crudos = lista(value.hitos, 1, TIMELINE_LIMITES.hitos)
  if (titulo === INVALIDO || !crudos) return null
  const hitos = crudos.map(toHito)
  if (hitos.some((h) => !h)) return null
  const out: Timeline = { hitos: hitos as Hito[] }
  if (titulo) out.titulo = titulo
  return out
}
