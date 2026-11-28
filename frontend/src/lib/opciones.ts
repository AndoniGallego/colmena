import { clip } from './formato'


export interface Opcion {
  label: string
  detalle: string
  recomendada: boolean
}

export interface Opciones {
  pregunta: string
  opciones: Opcion[]
}

export const MAX_OPCIONES = 6
export const MAX_LABEL = 80
export const MAX_DETALLE = 200
export const MAX_PREGUNTA = 300

export function toOpciones(value: unknown): Opciones | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  if (!Array.isArray(o.opciones)) return null
  const opciones: Opcion[] = []
  for (const raw of o.opciones) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const r = raw as Record<string, unknown>
    const label = clip(r.label, MAX_LABEL)
    if (!label) continue
    opciones.push({ label, detalle: clip(r.detalle, MAX_DETALLE), recomendada: r.recomendada === true })
    if (opciones.length === MAX_OPCIONES) break
  }
  return opciones.length ? { pregunta: clip(o.pregunta, MAX_PREGUNTA), opciones } : null
}

export const replyText = (n: number, label: string) => `${n}. ${label}`

/** One line per card, in card order: what a grouped reply sends. */
export const groupReply = (lines: string[]) => lines.join('\n')
