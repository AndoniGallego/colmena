import type { BloquePregunta } from '../api/types'
import { t } from '../i18n'
import type { Formulario } from './formulario'
import type { FormaRespuesta } from './notchRespuesta'
import { buildReply, type Respuesta } from './stepper'

/** Lo que dibuja una tarjeta de Te toca. */
export type VistaTarjeta = { tipo: 'pasos'; bloques: BloquePregunta[]; paso: number } | { tipo: 'formulario'; formulario: Formulario } | FormaRespuesta

/** Tarjetas que se ven a la vez en el panel. */
export const MAX_TARJETAS = 3
const MAX_CAMPOS = 3

type BloqueOpciones = Extract<BloquePregunta, { tipo: 'opciones' }>
const sonOpciones = (bloques: BloquePregunta[]): bloques is BloqueOpciones[] => bloques.every((b) => b.tipo === 'opciones')

/**
 * Un bloque de opciones deja la forma de hoy; varios, todos de opciones, van paso a paso; un formulario corto se
 * completa en la tarjeta. Lo demás (mezcla, varios formularios, uno largo) se contesta en Colmena.
 */
export function vistaDe(forma: FormaRespuesta, bloques: BloquePregunta[]): VistaTarjeta {
  if (!bloques.length) return forma
  const responderEnColmena: VistaTarjeta = { tipo: 'abrir', motivo: t('notch.tarjeta.responderEnColmena') }
  if (bloques.length === 1) {
    const b = bloques[0]
    if (b.tipo === 'opciones') return forma
    return b.campos.length <= MAX_CAMPOS ? { tipo: 'formulario', formulario: { titulo: b.titulo, campos: b.campos } } : responderEnColmena
  }
  return sonOpciones(bloques) ? { tipo: 'pasos', bloques, paso: 0 } : responderEnColmena
}

/** El mismo mensaje que manda el paso a paso del chat: una línea por pregunta; '' si falta alguna. */
export function respuestaPasos(bloques: BloquePregunta[], elegidas: (number | string)[]): string {
  if (!sonOpciones(bloques)) return ''
  const respuestas = bloques.map((_, k): Respuesta | null => {
    const e = elegidas[k]
    if (typeof e === 'number') return { kind: 'opcion', i: e }
    return typeof e === 'string' ? { kind: 'texto', text: e } : null
  })
  return buildReply(bloques, respuestas) ?? ''
}
