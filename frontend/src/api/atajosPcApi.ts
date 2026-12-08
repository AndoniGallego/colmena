import { ACCIONES_PC, type AccionPc } from '../lib/atajosWindows'
import { pedir } from './cliente'
import { ApiError } from './types'

export interface FilaAtajoPc {
  accion: AccionPc
  atajo: string
  defecto: string
  ocupado: boolean
}
export interface EstadoAtajosPc {
  conectada: boolean
  atajos: FilaAtajoPc[] | null
}
export interface RespuestaCambioPc {
  codigo: string
  activo?: string
  otra?: AccionPc
}

const ATAJO_MAX = 40
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const atajo = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= ATAJO_MAX
const accion = (v: unknown): v is AccionPc => typeof v === 'string' && (ACCIONES_PC as readonly string[]).includes(v)

/** Las 4 filas en el orden de la PC o nada: una fila rara no se muestra a medias. */
export function normalizarEstadoAtajosPc(raw: unknown): EstadoAtajosPc {
  const o = obj(raw)
  const conectada = o.conectada === true
  const lista = Array.isArray(o.atajos) ? o.atajos.map(obj) : []
  const filas: FilaAtajoPc[] = []
  lista.forEach((f, i) => {
    if (f.accion === ACCIONES_PC[i] && accion(f.accion) && atajo(f.atajo) && atajo(f.defecto) && typeof f.ocupado === 'boolean')
      filas.push({ accion: f.accion, atajo: f.atajo, defecto: f.defecto, ocupado: f.ocupado })
  })
  return { conectada, atajos: filas.length === ACCIONES_PC.length && lista.length === filas.length ? filas : null }
}

export async function getAtajosPc(f: typeof fetch = fetch): Promise<EstadoAtajosPc> {
  return normalizarEstadoAtajosPc(await (await pedir('/api/atajos-pc', {}, { f, fallo: 'No pude leer los atajos de la PC' })).json())
}

export async function postCambiarAtajoPc(a: AccionPc, nuevo: string, f: typeof fetch = fetch): Promise<RespuestaCambioPc> {
  try {
    const r = obj(await (await pedir('/api/atajos-pc/cambiar', { method: 'POST', body: JSON.stringify({ accion: a, atajo: nuevo }) }, { f, fallo: 'No pude cambiarlo en la PC' })).json())
    const out: RespuestaCambioPc = { codigo: typeof r.codigo === 'string' ? r.codigo : 'fallo_pc' }
    if (atajo(r.activo)) out.activo = r.activo
    if (accion(r.otra)) out.otra = r.otra
    return out
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) return { codigo: 'invalido' }
    throw e
  }
}
