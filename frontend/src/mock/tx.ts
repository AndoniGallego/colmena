import { watch } from 'vue'
import { idioma } from '../i18n'

export const tx = (es: string, en: string): string => (idioma.value === 'en' ? en : es)

export function recargarAlCambiarIdioma(recargar: () => void = () => location.reload()): () => void {
  return watch(idioma, recargar)
}
