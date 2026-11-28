import { pedir } from './cliente'
import { normalizeClaudeUso } from '../lib/usoClaude'
import type { UsoPlan } from '../lib/usoPlan'

export type { UsoPlan }

export function normalizarUsoPlan(raw: any): UsoPlan | null {
  if (!raw || typeof raw !== 'object' || raw.sin_datos) return null
  const l = normalizeClaudeUso({ limites: raw }).limites
  if (!l) return null
  const edad = raw.edad_s
  return { fiveHour: l.fiveHour, sevenDay: l.sevenDay, actualizado: l.actualizado, edadS: typeof edad === 'number' && Number.isFinite(edad) && edad >= 0 ? edad : null }
}

export async function getUsoLimites(f: typeof fetch = fetch): Promise<UsoPlan | null> {
  const res = await pedir('/api/uso/limites', {}, { f, fallo: 'No pude leer el uso del plan' })
  return normalizarUsoPlan(await res.json())
}
