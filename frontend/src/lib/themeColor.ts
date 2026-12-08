import type { Theme } from './storage'

const FONDO: Record<Theme, string> = { dark: '#0c0e0d', light: '#f3f5f1' }

/** La elección del usuario manda sobre el esquema del sistema: las dos metas toman el fondo del tema. */
export function sincronizarThemeColor(tema: Theme, doc: Document = document) {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', FONDO[tema])
}
