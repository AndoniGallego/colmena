/** Un objeto con un texto por clave que se resuelve al leerlo, así sigue al idioma activo. */
export function textosVivos<K extends string>(claves: readonly K[], texto: (k: K) => string): Record<K, string> {
  const out = {} as Record<K, string>
  for (const k of claves) Object.defineProperty(out, k, { get: () => texto(k), enumerable: true })
  return out
}
