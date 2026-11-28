import type { AgentCtx, CtxCompact } from '../api/types'
import { fmtTokens } from './formato'
import { ago } from './time'

/** Texto corto del chat de sesión: "18% · 179k". */
export const ctxShort = (c: AgentCtx) => `${c.pct}% · ${fmtTokens(c.tokens)}`

export function compactText(c: Pick<CtxCompact, 'pre' | 'post'>): string {
  return `${fmtTokens(c.pre)} → ${fmtTokens(c.post)}`
}

/** "179k de 1M tokens · compactada 2 veces, la última hace 3 h (229k → 23k)". */
export function ctxLine(c: AgentCtx, now: number): string {
  const base = `${fmtTokens(c.tokens)} de ${fmtTokens(c.window)} tokens`
  if (!c.compactaciones) return base
  const veces = c.compactaciones === 1 ? 'compactada 1 vez' : `compactada ${c.compactaciones} veces`
  const last = c.ultima_compactacion
  const cuando = last ? ago(last.ts, now) : ''
  const tail = last ? ` (${compactText(last)})` : ''
  return `${base} · ${veces}${cuando ? `, la última ${cuando}` : ''}${tail}`
}
