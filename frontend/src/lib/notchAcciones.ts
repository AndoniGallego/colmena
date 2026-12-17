// De qué celda del panal sale cada acción del panel abierto (Colmena, Meet). Cada una prefiere una celda de
// su lado; si está vacía, la ocupada más cercana; sin sesiones, el núcleo (-1). Celdas: 0 arriba a la derecha y sigue
// el reloj (enjambreMotor, lugarXY).
export type AccionPanel = 'colmena' | 'meet'

/** Sin sesiones, los botones salen del centro del panal. */
export const NUCLEO = -1

const PREFERIDOS: Record<AccionPanel, readonly number[]> = {
  colmena: [5, 4, 3, 0, 2, 1],
  meet: [0, 1, 2, 5, 3, 4],
}

export function anillosDeSalida<A extends AccionPanel>(acciones: readonly A[], ocupados: readonly number[]): Record<A, number> {
  const hay = new Set(ocupados)
  const out = {} as Record<A, number>
  for (const a of acciones) out[a] = PREFERIDOS[a].find((l) => hay.has(l)) ?? NUCLEO
  return out
}
