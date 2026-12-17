import type { Subagente } from '../api/types'
import { t } from '../i18n'

export const VISIBLE_MAX = 5

/** El que arrancó último entre los que trabajan; si nadie trabaja, el primero de la lista. */
export function latest(items: Subagente[]): Subagente | null {
  const w = items.filter((a) => a.estado === 'trabajando')
  if (!w.length) return items[0] ?? null
  return w.reduce((a, b) => (b.segundos < a.segundos ? b : a))
}

export function stepOf(a: Subagente): string {
  return a.estado === 'sin_actividad' ? t('chat.subs.pasoSinActividad') : a.paso
}

export function anyWorking(items: Subagente[]): boolean {
  return items.some((a) => a.estado === 'trabajando')
}
