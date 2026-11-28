/** Helpers de formato compartidos: un solo lugar para lo que antes se repetía por archivo. */

export const pad2 = (n: number) => String(n).padStart(2, '0')

/** Segundos a "m:ss" (0 si es negativo). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`
}

/** 900 -> "900 B", 2048 -> "2 KB", 1,5 MB -> "1.5 MB", 3 MB -> "3 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.0', '')} MB`
}

/** Texto recortado a `max` con "…"; lo que no es string cuenta como vacío. */
export function clip(v: unknown, max: number): string {
  const t = typeof v === 'string' ? v.trim() : ''
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** "1 archivo" / "3 archivos". */
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** 999 -> "999", 179402 -> "179k", 1000000 -> "1M", 1500000 -> "1,5M". */
export function fmtTokens(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  const m = Math.round(n / 100_000) / 10
  return `${String(m).replace('.', ',')}M`
}

export const capitalize = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)
