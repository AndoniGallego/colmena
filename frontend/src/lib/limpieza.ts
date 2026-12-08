import type { LimpiezaBloqueo, LimpiezaItem, LimpiezaPreviewItem, LimpiezaRazon } from '../api/types'

import { t } from '../i18n'

export const DIAS_MIN = 1
export const DIAS_MAX = 30
export const HOLD_MS = 1000

export const itemKey = (i: { tipo: string; target_id: string }) => `${i.tipo}:${i.target_id}`

export const clampDias = (n: number) => Math.min(DIAS_MAX, Math.max(DIAS_MIN, Math.round(Number.isFinite(n) ? n : DIAS_MIN)))

export function razonLabel(r: LimpiezaRazon): string {
  if (r.tipo === 'quieto') return t('secciones.limpieza.razonQuieta', { n: r.dias }, r.dias)
  if (r.tipo === 'sin_claude') return t('secciones.limpieza.razonSinClaude', { n: r.dias }, r.dias)
  return t('secciones.limpieza.razonMergeada', { rama: r.rama })
}

export const razonIcon = (r: LimpiezaRazon): 'pulse' | 'terminal' | 'check' => (r.tipo === 'quieto' ? 'pulse' : r.tipo === 'sin_claude' ? 'terminal' : 'check')

export const bloqueoLabel = (b: LimpiezaBloqueo): string => (b === 'corriendo' ? t('secciones.limpieza.bloqueoProceso') : t('secciones.limpieza.bloqueoSinLeer'))

export const chipLabel = (n: number) => t('compartido.limpieza.chip', n)

export const selectable = (i: LimpiezaItem) => i.bloqueado === null

export interface Grupo {
  workspace: string
  items: LimpiezaItem[]
}

/** Los elegibles agrupados por workspace en el orden que llegan; los bloqueados van aparte, al final. */
export function agrupar(items: LimpiezaItem[]): { grupos: Grupo[]; bloqueados: LimpiezaItem[] } {
  const grupos: Grupo[] = []
  for (const i of items.filter(selectable)) {
    const g = grupos.find((x) => x.workspace === i.workspace)
    if (g) g.items.push(i)
    else grupos.push({ workspace: i.workspace, items: [i] })
  }
  return { grupos, bloqueados: items.filter((i) => !selectable(i)) }
}

/** Qué marcar al abrir la hoja: la preselección de Centinela (solo ids que sean candidatos libres) o lo que propone el server. */
export function marcasIniciales(items: LimpiezaItem[], preseleccion?: string[] | null): Record<string, boolean> {
  const wanted = preseleccion ? new Set(preseleccion) : null
  const out: Record<string, boolean> = {}
  for (const i of items) {
    if (!selectable(i)) continue
    out[itemKey(i)] = wanted ? wanted.has(i.target_id) : i.marcado
  }
  return out
}

/** Motivo en ámbar para una fila que el server no deja cerrar en la revisión. */
export function motivoRevision(p: LimpiezaPreviewItem): string | null {
  if (p.bloqueantes.length || (p.preview && p.preview.bloqueantes.length)) {
    const only = [...p.bloqueantes, ...(p.preview?.bloqueantes ?? [])].every((b) => b.status === 'unknown')
    return only ? t('secciones.limpieza.motivoNoSe') : t('secciones.limpieza.motivoTrabajando')
  }
  if (p.error || !p.preview) {
    const e = (p.errorOriginal ?? p.error).toLowerCase()
    if (!e) return t('secciones.limpieza.motivoCambio')
    if (e.includes('cambi')) return t('secciones.limpieza.motivoCambio')
    if (e.includes('ya no está')) return t('secciones.limpieza.motivoYaNoEsta')
    return p.error
  }
  return null
}
