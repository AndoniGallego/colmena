/** Hash estable de un id de sesión: el mock reparte datos distintos por sesión sin azar. */
export function semilla(sid: string): number {
  let h = 0
  for (const c of sid) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}
