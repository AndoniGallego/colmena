import type { Traba, TrabaTipo } from '../api/types'
import { t as tr } from '../i18n'
import { ago } from './time'

const TIPOS = new Set<string>(['repetida', 'fallando', 'colgada', 'quieta'])
const DETALLE_MAX = 160

/** `now` en ms; `desde` viene en segundos. */
export function rotuloTraba(traba: Traba, now: number): string {
  const cuando = traba.desde > 0 ? ago(new Date(traba.desde * 1000).toISOString(), now) : ''
  const rotulo = tr(`compartido.trabas.${traba.tipo}`)
  return cuando ? `${rotulo} · ${cuando}` : rotulo
}

export function normalizeTraba(raw: unknown): Traba | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (typeof o.tipo !== 'string' || !TIPOS.has(o.tipo)) return undefined
  const desde = Number(o.desde)
  return {
    tipo: o.tipo as TrabaTipo,
    desde: Number.isFinite(desde) ? desde : 0,
    detalle: typeof o.detalle === 'string' ? o.detalle.slice(0, DETALLE_MAX) : '',
  }
}
