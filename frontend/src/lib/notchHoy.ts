import type { Mr, TipoNecesidad } from '../api/mrsApi'
import type { Diario, EstadoFuenteDiario } from '../api/types'

export type TipoRenglonHoy = 'mr' | 'seguir' | 'ticket' | 'sesion'

export interface RenglonHoy {
  id: string
  tipo: TipoRenglonHoy
  texto: string
  /** MR: su ref; sesión/seguir: el session_id; null si no se puede accionar. */
  ref: string | null
  /** Solo tickets, solo https. */
  url?: string
  hecho?: boolean
}

export type EstadoHoy = 'listo' | 'armando' | 'vacio' | 'sin-diario'
export type AvisoFuente = { fuente: string; estado: Exclude<EstadoFuenteDiario, 'ok'> }

export const MAX_RENGLONES = 5

/** Lo de un MR que pide a Ando hoy; los comentarios y el tope ya los muestra la bandeja de MRs. */
const NECESIDADES_HOY: ReadonlySet<TipoNecesidad> = new Set(['pipeline', 'conflicto', 'review'])

function renglonMr(m: Mr): RenglonHoy | null {
  if (m.pausado) return null
  const n = m.necesita.find((x) => NECESIDADES_HOY.has(x.tipo))
  if (!n) return null
  return { id: `mr:${m.ref}`, tipo: 'mr', texto: `!${m.iid} ${m.titulo} · ${n.texto}`, ref: m.ref }
}

/** Primero los MRs que piden algo, después lo del diario, hasta 5. */
export function renglonesHoy(diario: Diario | null, mrs: Mr[]): RenglonHoy[] {
  const deMrs = mrs.map(renglonMr).filter((r): r is RenglonHoy => r !== null)
  const delDiario: RenglonHoy[] = (diario?.hoy ?? []).map((r) => ({
    id: r.id,
    tipo: r.tipo,
    texto: r.texto,
    ref: r.ref,
    ...(r.url ? { url: r.url } : {}),
  }))
  return [...deMrs, ...delDiario].slice(0, MAX_RENGLONES)
}

/** `falloCarga`: no se pudo pedir el diario. Si no hay nada que mostrar y todo falló, se dice; nunca queda como vacío. */
export function estadoHoy(diario: Diario | null, renglones: RenglonHoy[], falloCarga = false): EstadoHoy {
  if (renglones.length) return 'listo'
  if (!diario) return falloCarga ? 'sin-diario' : 'armando'
  const fuentes = Object.values(diario.fuentes)
  if (fuentes.length && fuentes.every((f) => f.estado === 'fallo')) return 'sin-diario'
  if (diario.estado === 'armando') return 'armando'
  return 'vacio'
}

/** Una línea por fuente que no respondió, carga o no está configurada. */
export function avisosFuentes(diario: Diario | null): AvisoFuente[] {
  const out: AvisoFuente[] = []
  for (const [fuente, f] of Object.entries(diario?.fuentes ?? {})) {
    if (f.estado !== 'ok') out.push({ fuente, estado: f.estado })
  }
  return out
}

/** Solo https, sin usuario ni clave en la URL, y el host (con su puerto) en la lista permitida. */
export function urlAbrible(url: string, hosts: string[]): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false
  const host = u.host.toLowerCase()
  return hosts.some((h) => h.toLowerCase() === host)
}

/** Un renglón se puede tocar solo si su destino abre algo: no hay clics mudos. */
export function renglonTocable(r: RenglonHoy, hosts: string[], sesionesAbiertas: ReadonlySet<string>): boolean {
  switch (r.tipo) {
    case 'sesion':
    case 'seguir':
      return r.ref !== null && sesionesAbiertas.has(r.ref)
    case 'ticket':
      return !!r.url && urlAbrible(r.url, hosts)
    case 'mr':
      return r.ref !== null
  }
}
