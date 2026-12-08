import type { AgentCtx, CtxCompact } from '../api/types'
import { t } from '../i18n'
import { fmtTokens } from './formato'
import { ago } from './time'

/** Texto corto del chat de sesión: "18% · 179k". */
export const ctxShort = (c: AgentCtx) => `${c.pct}% · ${fmtTokens(c.tokens)}`

export function compactText(c: Pick<CtxCompact, 'pre' | 'post'>): string {
  return `${fmtTokens(c.pre)} → ${fmtTokens(c.post)}`
}

/** "179k de 1M tokens · compactada 2 veces, la última hace 3 h (229k → 23k)". */
export function ctxLine(c: AgentCtx, now: number): string {
  const base = t('compartido.contexto.base', { tokens: fmtTokens(c.tokens), ventana: fmtTokens(c.window) })
  if (!c.compactaciones) return base
  const veces = t('compartido.contexto.veces', c.compactaciones)
  const last = c.ultima_compactacion
  const cuando = last ? ago(last.ts, now) : ''
  const tail = last ? ` (${compactText(last)})` : ''
  return `${base} · ${veces}${cuando ? t('compartido.contexto.ultima', { cuando }) : ''}${tail}`
}
