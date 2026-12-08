import { t } from '../i18n'
import type { DiosDia, DiosTokens } from './usoClaude'

export type DesgloseKey = 'input' | 'cache_write' | 'cache_read' | 'output'
export const DESGLOSE_KEYS: DesgloseKey[] = ['input', 'cache_write', 'cache_read', 'output']
export const desgloseLabel = (key: DesgloseKey): string => t(`secciones.tokens.${key}`)

export interface Tramo {
  key: DesgloseKey
  label: string
  n: number
  pct: number
}

export function desglose(tk: Pick<DiosTokens, DesgloseKey>): Tramo[] {
  const total = tk.input + tk.cache_write + tk.cache_read + tk.output
  return DESGLOSE_KEYS.map((key) => ({ key, label: desgloseLabel(key), n: tk[key], pct: total ? (tk[key] * 100) / total : 0 }))
}

export interface Barra {
  fecha: string
  total: number
  /** Altura 0..1 contra el día más alto (o el tope, si es mayor). */
  h: number
  tope: boolean
  label: string
}

const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']
export function diaLabel(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number)
  if (!y || !m || !d) return fecha
  return `${t(`secciones.dia.${DIAS[new Date(y, m - 1, d).getDay()]}`)} ${d}`
}

export function barras(dias: DiosDia[], n: number, tope: number): { barras: Barra[]; topeH: number | null } {
  const rows = dias.slice(-n)
  const max = Math.max(1, tope, ...rows.map((d) => d.total))
  return {
    barras: rows.map((d) => ({ fecha: d.fecha, total: d.total, h: d.total / max, tope: tope > 0 && d.total >= tope, label: diaLabel(d.fecha) })),
    topeH: tope > 0 ? tope / max : null,
  }
}
