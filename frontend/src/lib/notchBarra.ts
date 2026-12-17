import { cmpActividadDesc, cmpTeToca, type SesionNotch } from './notchCeldas'
import { ordenarConHijas, type ConNivel } from './notchHijas'

export interface GrupoDestino {
  workspace: string
  opciones: ConNivel<SesionNotch>[]
}

/**
 * Las sesiones del chip por workspace: te-toca primero (la que espera hace más), después por actividad; cada workspace
 * va donde aparece su primera sesión en ese orden y, adentro, cada hija bajo su madre.
 */
export function gruposDestino(sesiones: SesionNotch[]): GrupoDestino[] {
  const teToca = sesiones.filter((s) => s.estado === 'te-toca').sort(cmpTeToca)
  const resto = sesiones.filter((s) => s.estado !== 'te-toca').sort(cmpActividadDesc)
  const porWorkspace = new Map<string, SesionNotch[]>()
  for (const s of [...teToca, ...resto]) {
    const l = porWorkspace.get(s.workspace)
    if (l) l.push(s)
    else porWorkspace.set(s.workspace, [s])
  }
  return [...porWorkspace].map(([workspace, l]) => ({ workspace, opciones: ordenarConHijas(l) }))
}

/** Las mismas sesiones, en lista plana y en el orden en que se ven (el del teclado). */
export function opcionesDestino(sesiones: SesionNotch[]): SesionNotch[] {
  return gruposDestino(sesiones).flatMap((g) => g.opciones.map((o) => o.sesion))
}

/**
 * La última que Ando miró si sigue abierta; si no, la de actividad más reciente que no está en Te toca (escribirle a una
 * con pregunta pendiente no manda nada); solo si todas esperan, la más reciente.
 */
export function elegirDestino(mirada: string | null, sesiones: SesionNotch[]): string | null {
  if (mirada && sesiones.some((s) => s.session_id === mirada)) return mirada
  const porActividad = [...sesiones].sort(cmpActividadDesc)
  return (porActividad.find((s) => s.estado !== 'te-toca') ?? porActividad[0])?.session_id ?? null
}
