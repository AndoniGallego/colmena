import { clip } from './formato'

export interface PreguntaRef {
  sig: string
  recomendada?: string
  porque?: string
}

export function toPreguntaRef(value: unknown): PreguntaRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  const sig = clip(o.sig, 120)
  if (!sig) return null
  const out: PreguntaRef = { sig }
  const rec = clip(o.recomendada, 80)
  if (rec) out.recomendada = rec
  const pq = clip(o.porque, 200)
  if (pq) out.porque = pq
  return out
}
