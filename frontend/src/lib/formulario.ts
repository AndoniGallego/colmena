import { clip } from './formato'
import { MAX_DETALLE, MAX_LABEL, MAX_PREGUNTA, type Opcion } from './opciones'

/** Bloque ```formulario: varias decisiones juntas en una tarjeta y una sola respuesta. */
export const FORMULARIO_LIMITES = { campos: 8, opciones: 6, titulo: 100, pregunta: MAX_PREGUNTA, id: 30, respuesta: 1000 } as const

export interface CampoFormulario {
  id: string
  pregunta: string
  opciones: Opcion[]
  /** Campo de texto libre (solo cuando no tiene opciones). */
  texto: boolean
  opcional: boolean
}

export interface Formulario {
  titulo: string
  campos: CampoFormulario[]
}

/** Lo respondido por id: el índice de la opción elegida o el texto escrito. */
export type Valores = Record<string, number | string | undefined>

/** Espacios y saltos de línea normalizados; lo que no es texto queda vacío. */
const unaLinea = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')

const idLimpio = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, FORMULARIO_LIMITES.id) : '')

function toOpciones(raw: unknown): Opcion[] {
  if (!Array.isArray(raw)) return []
  const out: Opcion[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue
    const o = r as Record<string, unknown>
    const label = clip(unaLinea(o.label), MAX_LABEL)
    if (!label) continue
    out.push({ label, detalle: clip(o.detalle, MAX_DETALLE), recomendada: o.recomendada === true })
    if (out.length === FORMULARIO_LIMITES.opciones) break
  }
  return out
}

export function toFormulario(value: unknown): Formulario | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  if (!Array.isArray(o.campos)) return null
  const campos: CampoFormulario[] = []
  const vistos = new Set<string>()
  for (const [pos, raw] of o.campos.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const r = raw as Record<string, unknown>
    const pregunta = clip(r.pregunta, FORMULARIO_LIMITES.pregunta)
    const opciones = toOpciones(r.opciones)
    const texto = !opciones.length && r.texto === true
    if (!pregunta || (!opciones.length && !texto)) continue
    const id = idLimpio(r.id) || `c${pos + 1}`
    if (vistos.has(id)) continue
    vistos.add(id)
    campos.push({ id, pregunta, opciones, texto, opcional: r.opcional === true })
    if (campos.length === FORMULARIO_LIMITES.campos) break
  }
  return campos.length ? { titulo: clip(unaLinea(o.titulo), FORMULARIO_LIMITES.titulo), campos } : null
}

/** Respuesta ya normalizada del campo, o '' si no hay. */
function lineaDe(c: CampoFormulario, v: number | string | undefined): string {
  if (c.opciones.length) {
    const o = typeof v === 'number' ? c.opciones[v] : undefined
    return o ? `${v as number + 1}. ${unaLinea(o.label)}` : ''
  }
  return typeof v === 'string' ? unaLinea(v).slice(0, FORMULARIO_LIMITES.respuesta) : ''
}

/** Ids de los campos obligatorios todavía sin responder. */
export const faltan = (f: Formulario, valores: Valores): string[] => f.campos.filter((c) => !c.opcional && !lineaDe(c, valores[c.id])).map((c) => c.id)

/** El mensaje único que se manda, o null si falta algún obligatorio. */
export function respuestaFormulario(f: Formulario, valores: Valores): string | null {
  if (faltan(f, valores).length) return null
  const lineas = f.campos.map((c) => `- ${c.id}: ${lineaDe(c, valores[c.id]) || '(sin respuesta)'}`)
  return [encabezado(f), ...lineas].join('\n')
}

const encabezado = (f: Formulario) => `Formulario${unaLinea(f.titulo) ? ` «${unaLinea(f.titulo)}»` : ''}:`

/** Cierra la tarjeta cuando el mensaje siguiente es su propia respuesta, o un texto cualquiera que no es de otro formulario. */
export function cerradoPorRespuesta(f: Formulario, answer: string | null | undefined): boolean {
  if (answer == null) return false
  if (!/^Formulario(?: «[^»\n]*»)?:/.test(answer)) return true
  return answer.split('\n', 1)[0] === encabezado(f)
}

/** Lo que se contestó, pregunta por pregunta, leído del mensaje que mandó la tarjeta; null si no es de este formulario. */
export function resumenRespuesta(f: Formulario, answer: string | null | undefined): { pregunta: string; respuesta: string }[] | null {
  if (answer == null) return null
  const [cabeza, ...resto] = answer.split('\n')
  if (cabeza !== encabezado(f)) return null
  const por = new Map<string, string>()
  for (const l of resto) {
    const m = /^- ([a-z0-9_-]+): (.*)$/.exec(l)
    if (m) por.set(m[1], m[2])
  }
  return f.campos.map((c) => {
    const v = por.get(c.id) ?? ''
    const respuesta = v === '(sin respuesta)' ? '' : c.opciones.length ? v.replace(/^\d+\. /, '') : v
    return { pregunta: c.pregunta, respuesta }
  })
}

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** Identifica este formulario en este mensaje: guarda el borrador y evita contestarlo dos veces. */
export const signatureFormulario = (id: string, f: Formulario) =>
  `${id}:form:${hash([f.titulo, ...f.campos.map((c) => `${c.id}\u0001${c.pregunta}\u0001${c.opciones.map((o) => o.label).join('\u0002')}\u0001${c.texto}`)].join('\u0003'))}`

const borradores = new Map<string, Valores>()
const MAX_BORRADORES = 20

/** Lo que Ando fue completando, para que no se pierda si la tarjeta se desmonta (cambio de chat, scroll). */
export function guardarBorrador(sig: string, valores: Valores): void {
  const util = Object.fromEntries(Object.entries(valores).filter(([, v]) => v !== undefined && v !== ''))
  borradores.delete(sig)
  if (!Object.keys(util).length) return
  borradores.set(sig, util)
  if (borradores.size > MAX_BORRADORES) borradores.delete(borradores.keys().next().value as string)
}

export const leerBorrador = (sig: string): Valores => ({ ...borradores.get(sig) })
