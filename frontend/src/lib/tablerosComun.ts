import { clip } from './formato'

/** Validación compartida de los bloques ```kanban, ```timeline y ```grafico: estricta en forma y cantidades;
 * los textos largos se recortan (como en pruebas y plan) para que un texto de más no tire la tarjeta. */

/** Marca de campo inválido: el bloque entero no vale y se muestra como código. */
export const INVALIDO = Symbol('invalido')

export const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Texto obligatorio: string con contenido, recortado; si no, INVALIDO. */
export function requerido(v: unknown, max: number): string | typeof INVALIDO {
  return typeof v === 'string' && v.trim() ? clip(v.replace(/\s+/g, ' '), max) : INVALIDO
}

/** Texto opcional: ausente (o null) da undefined; si está, tiene que ser texto. Un texto en blanco cuenta como ausente. */
export function opcional(v: unknown, max: number): string | undefined | typeof INVALIDO {
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'string') return INVALIDO
  return v.trim() ? clip(v.replace(/\s+/g, ' '), max) : undefined
}

/** Lista con entre `min` y `max` elementos; si no, null. */
export const lista = (v: unknown, min: number, max: number): unknown[] | null =>
  Array.isArray(v) && v.length >= min && v.length <= max ? v : null
