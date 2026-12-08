import type { Despertador, DisparoDespertador } from '../api/despertadoresApi'
import { t } from '../i18n'

export type ChipId = '15' | '30' | '60' | '120' | 'hora' | 'fin'
export const chips = (): { id: ChipId; label: string }[] => [
  { id: '15', label: t('hojas.despertar.c15') },
  { id: '30', label: t('hojas.despertar.c30') },
  { id: '60', label: t('hojas.despertar.c60') },
  { id: '120', label: t('hojas.despertar.c120') },
  { id: 'hora', label: t('hojas.despertar.chipHora') },
  { id: 'fin', label: t('hojas.despertar.chipFin') },
]

export const textoSugerido = () => t('hojas.despertar.textoSugerido')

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

const ESTADOS = new Set(['pendiente', 'por_entregar', 'entregado', 'salteado', 'cancelado', 'vencido', 'sin_destino', 'fallido', 'incierto'])
export const estadoDespertador = (e: string) => (ESTADOS.has(e) ? t(`hojas.despertar.estado.${e}`) : e)

/** Lo que muestra el relojito: el próximo vivo de esa sesión; los de hora antes que los de evento. */
export function relojDe(items: Despertador[], pane: string): string {
  const vivos = items.filter((d) => d.destino.pane_id === pane && vivo(d) && d.cuando_texto)
  vivos.sort((a, b) => (a.vence ?? Infinity) - (b.vence ?? Infinity))
  return vivos[0]?.cuando_texto ?? ''
}
