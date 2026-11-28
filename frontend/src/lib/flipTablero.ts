/**
 * FLIP del tablero solo en vertical: la tarjeta se corre con transform y conserva su altura real.
 * Así, si una fila se expande en medio del reorden, empuja a las de abajo en vez de taparlas.
 */
export function deltasFlip(antes: Map<string, number>, despues: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [id, top] of despues) {
    const prev = antes.get(id)
    if (prev === undefined) continue
    const dy = prev - top
    if (Math.abs(dy) >= 0.5) out.set(id, dy)
  }
  return out
}

/** Filtra lo que ya no está en la página, para no pedirle a GSAP un target que no existe. */
export function vivos<T extends Element>(els: (T | null | undefined)[]): T[] {
  return els.filter((e): e is T => !!e && e.isConnected)
}
