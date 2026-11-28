import type { Despertador, DisparoDespertador } from '../api/despertadoresApi'

export type ChipId = '15' | '30' | '60' | '120' | 'hora' | 'fin'
export const CHIPS: { id: ChipId; label: string }[] = [
  { id: '15', label: '15 min' },
  { id: '30', label: '30 min' },
  { id: '60', label: '1 h' },
  { id: '120', label: '2 h' },
  { id: 'hora', label: 'Hora…' },
  { id: 'fin', label: 'Cuando termine…' },
]

export const TEXTO_SUGERIDO = 'Retomá donde quedaste y contame en qué estás'

export interface Fin {
  tipo: 'sesion' | 'mr'
  /** pane_id de la sesión o «proyecto:iid» del MR. */
  id: string
  nombre: string
}

export function disparoDe(sel: { chip: ChipId | null; hora?: string; fin?: Fin | null }): DisparoDespertador | null {
  const { chip } = sel
  if (!chip) return null
  if (chip === 'hora') {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(sel.hora ?? '')
    return m ? { tipo: 'hora', hora: `${m[1].padStart(2, '0')}:${m[2]}` } : null
  }
  if (chip === 'fin') {
    const f = sel.fin
    if (!f) return null
    return f.tipo === 'mr' ? { tipo: 'pipeline_termina', mr: f.id } : { tipo: 'sesion_termina', sesion: f.id, nombre: f.nombre }
  }
  return { tipo: 'en', minutos: Number(chip) }
}

const VIVOS = new Set(['pendiente', 'por_entregar'])
export const vivo = (d: Despertador) => VIVOS.has(d.estado)

const ESTADOS: Record<string, string> = {
  pendiente: 'Pendiente',
  por_entregar: 'Por entregar',
  entregado: 'Entregado',
  salteado: 'Salteado',
  cancelado: 'Cancelado',
  vencido: 'Vencido',
  sin_destino: 'Sin sesión',
  fallido: 'Falló',
  incierto: 'Puede que haya llegado',
}
export const estadoDespertador = (e: string) => ESTADOS[e] ?? e

/** Lo que muestra el relojito: el próximo vivo de esa sesión; los de hora antes que los de evento. */
export function relojDe(items: Despertador[], pane: string): string {
  const vivos = items.filter((d) => d.destino.pane_id === pane && vivo(d) && d.cuando_texto)
  vivos.sort((a, b) => (a.vence ?? Infinity) - (b.vence ?? Infinity))
  return vivos[0]?.cuando_texto ?? ''
}
