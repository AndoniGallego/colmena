import type { Mr } from '../api/mrsApi'
import { boardState } from './app'

/** Opciones de «Cuando termine…»: las otras sesiones de Claude abiertas y los MRs propios.
 *  Los MRs llegan de afuera: el estado de MRs se carga aparte y no conviene arrastrarlo con el tablero. */
export function opcionesFin(pane: string, mrItems: Mr[] = []): { sesiones: { id: string; nombre: string }[]; mrs: { id: string; nombre: string }[] } {
  const sesiones: { id: string; nombre: string }[] = []
  for (const w of boardState.value.board?.workspaces ?? [])
    for (const t of w.tabs)
      for (const a of t.agents)
        if (a.pane_id !== pane && a.session_id && (!a.kind || a.kind === 'claude'))
          sesiones.push({ id: a.pane_id, nombre: a.title || t.label || a.pane_id })
  const propios = mrItems.filter((m) => m.rol === 'autor').map((m) => ({ id: m.ref, nombre: `!${m.iid} ${m.titulo}` }))
  return { sesiones, mrs: propios }
}
