export interface ConMadre {
  session_id: string
  madre: string | null
}

export interface ConNivel<T> {
  sesion: T
  nivel: number
}

/**
 * Cada hija va justo después de su madre (y de sus hermanas anteriores), con su profundidad. Si la madre no está en la
 * lista, la hija queda en su lugar con nivel 0. Una lista con ciclos no se cuelga: lo que quede suelto va al final.
 */
export function ordenarConHijas<T>(lista: readonly T[], de: (x: T) => ConMadre = (x) => x as unknown as ConMadre): ConNivel<T>[] {
  const ids = new Set(lista.map((s) => de(s).session_id))
  const hijasDe = new Map<string, T[]>()
  const raices: T[] = []
  for (const s of lista) {
    const { madre, session_id } = de(s)
    if (madre && madre !== session_id && ids.has(madre)) {
      const l = hijasDe.get(madre)
      if (l) l.push(s)
      else hijasDe.set(madre, [s])
    } else raices.push(s)
  }
  const salida: ConNivel<T>[] = []
  const puestas = new Set<T>()
  const poner = (s: T, nivel: number) => {
    if (puestas.has(s)) return
    puestas.add(s)
    salida.push({ sesion: s, nivel })
    for (const h of hijasDe.get(de(s).session_id) ?? []) poner(h, nivel + 1)
  }
  for (const s of raices) poner(s, 0)
  for (const s of lista) poner(s, 0)
  return salida
}

/** El título de la madre de `s` entre `todas`; null si no tiene o no se ve. */
export function tituloDeMadre(s: ConMadre, todas: readonly (ConMadre & { titulo: string })[]): string | null {
  if (!s.madre) return null
  return todas.find((x) => x.session_id === s.madre)?.titulo ?? null
}
