import { activityMs, asignarCeldas, cmpTeToca, type Asignacion, type EstadoSesion, type SesionNotch } from './notchCeldas'

/** Lugares de la colmena del notch: las 6 celdas del panal alrededor del núcleo (el centro del logo), una por sesión. */
export const LUGARES = 6

export interface AbejaSesion {
  /** 0..5 alrededor del núcleo, desde arriba a la derecha; estable mientras la sesión siga en el enjambre. */
  lugar: number
  session_id: string
  pane_id: string
  estado: EstadoSesion
  /** Desde cuándo espera (solo te toca). */
  desdeMs: number | null
  /** Te toca y además trabada. */
  urgente: boolean
}

/**
 * Ventaja de la que ya está en el enjambre: una de afuera de la misma clase entra solo si su actividad es más
 * reciente por más de esto. Evita que dos sesiones que se turnan la actividad vayan y vengan en el borde.
 */
export const MARGEN_ENTRADA_MS = 60_000

const clase = (x: SesionNotch) => (x.estado === 'te-toca' ? 0 : x.estado === 'trabajando' ? 1 : 2)

/** Las que van al enjambre: las que esperan primero (siempre entran), después por actividad con ventaja para las de adentro. */
function elegirConHisteresis(prev: Asignacion, s: SesionNotch[]): SesionNotch[] {
  const adentro = new Set(prev.filter(Boolean) as string[])
  const peso = (x: SesionNotch) => activityMs(x.last_activity) + (adentro.has(x.pane_id) ? MARGEN_ENTRADA_MS : 0)
  return [...s]
    .sort((a, b) => clase(a) - clase(b) || (clase(a) === 0 ? cmpTeToca(a, b) : peso(b) - peso(a)))
    .slice(0, LUGARES)
}

/** Mismo orden estable que las celdas: la que entra ocupa el lugar que dejó la que salió. */
export function asignarLugares(prev: Asignacion, s: SesionNotch[]): (string | null)[] {
  return asignarCeldas(prev, elegirConHisteresis(prev, s), LUGARES)
}

/** Las abejas ordenadas por lugar, sin los lugares vacíos. */
export function abejasDelEnjambre(a: Asignacion, s: SesionNotch[]): AbejaSesion[] {
  const porPane = new Map(s.map((x) => [x.pane_id, x]))
  const out: AbejaSesion[] = []
  for (let i = 0; i < Math.min(a.length, LUGARES); i++) {
    const p = a[i]
    const x = p ? porPane.get(p) : undefined
    if (!x) continue
    out.push({
      lugar: i,
      session_id: x.session_id,
      pane_id: x.pane_id,
      estado: x.estado,
      desdeMs: x.desdeMs,
      urgente: x.estado === 'te-toca' && x.traba,
    })
  }
  return out
}
