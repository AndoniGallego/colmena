import { t } from '../i18n'
import type { EstadoVisual } from './estadoVisual'

/** Cuánto dura como mucho el estado intermedio si el tablero no llega a mostrar que siguió. */
export const RETOMANDO_MS = 30_000

/**
 * Tras aprobar un permiso o contestar, el tablero todavía puede decir «Te necesita» unos segundos: la píldora pasa a
 * «Retomando…» para no contradecir al botón que dice «Verificando…». Si ya no espera al usuario, manda el estado real.
 */
export interface PillEstado {
  status: EstadoVisual
  label?: string
}

export function pillConRetomando(p: PillEstado, retomando: boolean): PillEstado {
  if (!retomando || p.status !== 'necesita') return p
  return { status: 'trabajando', label: t('compartido.estadoVisual.retomando') }
}
