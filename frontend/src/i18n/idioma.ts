export const IDIOMAS = ['es', 'en'] as const
export type Idioma = (typeof IDIOMAS)[number]
export type PreferenciaIdioma = 'auto' | Idioma

const esIdioma = (x: unknown): x is Idioma => (IDIOMAS as readonly unknown[]).includes(x)

export const normalizarPreferencia = (x: unknown): PreferenciaIdioma => (esIdioma(x) ? x : 'auto')

/** Automático toma el primer idioma del navegador que la pantalla conoce; si ninguno, inglés. */
export function resolverIdioma(pref: PreferenciaIdioma, navegador: readonly string[]): Idioma {
  if (pref !== 'auto') return pref
  for (const tag of navegador) {
    const base = tag.toLowerCase().split('-')[0]
    if (esIdioma(base)) return base
  }
  return 'en'
}

const REGIONAL: Record<Idioma, string> = { es: 'es-AR', en: 'en-US' }
export const etiquetaIntl = (i: Idioma) => REGIONAL[i]
