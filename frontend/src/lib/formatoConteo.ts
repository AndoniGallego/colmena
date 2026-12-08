/** Conteo para chips chicos: entero, sin negativos y "999+" desde 1000. */
export function formatoConteo(n: number): string {
  const v = Math.max(0, Math.trunc(n))
  return v >= 1000 ? '999+' : String(v)
}
