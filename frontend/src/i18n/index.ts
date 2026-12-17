import { computed, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { CLAVES, guardarTexto, leerTexto } from '../lib/storage'
import { en, es } from './catalogos'
import { etiquetaIntl, normalizarPreferencia, resolverIdioma, type Idioma, type PreferenciaIdioma } from './idioma'

export type { Idioma, PreferenciaIdioma } from './idioma'

const navegador = (): readonly string[] => {
  if (typeof navigator === 'undefined') return []
  return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : []
}

export const preferenciaIdioma = ref<PreferenciaIdioma>(normalizarPreferencia(leerTexto(CLAVES.idioma)))

export const i18n = createI18n({
  legacy: false,
  locale: resolverIdioma(preferenciaIdioma.value, navegador()),
  fallbackLocale: 'es',
  messages: { es, en },
  missingWarn: false,
  fallbackWarn: false,
})

const global = i18n.global
export const t = global.t
export const idioma = computed<Idioma>(() => global.locale.value as Idioma)
/** Etiqueta para Intl (fechas, números) según el idioma activo. */
export const localeIntl = () => etiquetaIntl(idioma.value)

function aplicarLang() {
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = idioma.value
}

/** Aplica una preferencia sin guardarla (otra ventana ya la guardó). */
export function tomarPreferencia(p: PreferenciaIdioma) {
  preferenciaIdioma.value = p
  global.locale.value = resolverIdioma(p, navegador())
  aplicarLang()
}

export function cambiarPreferencia(p: PreferenciaIdioma) {
  tomarPreferencia(p)
  guardarTexto(CLAVES.idioma, p)
}

/** Usa un idioma resuelto afuera (la app de Windows) sin tocar la preferencia. */
export function usarIdioma(i: Idioma) {
  global.locale.value = i
  aplicarLang()
}

aplicarLang()
