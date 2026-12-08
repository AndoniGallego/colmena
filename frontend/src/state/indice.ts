import { t as tr } from '../i18n'
import { reactive } from 'vue'
import * as api from '../api/indiceApi'
import type { ArchivoHunks, EntradaPapelera, EstadoIndice, ItemIndice, Lado, ResultadoCommit } from '../api/indiceApi'
import { ApiError } from '../api/types'
import { avisarAccion } from './avisoAccion'

/** Estado de la pestaña Commitear: lo preparado, las partes de cada archivo abierto y el mensaje. */

export interface ArchivoCargado {
  loading: boolean
  error: string
  data: ArchivoHunks | null
}

export const indice = reactive<{
  sid: string
  data: EstadoIndice | null
  loading: boolean
  error: string
  /** Hay una acción de escritura en vuelo: los botones se apagan. */
  ocupado: boolean
  archivos: Record<string, ArchivoCargado>
  mensaje: { borrador: string; propuesta: string; pedido: boolean }
  /** Lo descartado de este repo, lo más nuevo primero. */
  papelera: EntradaPapelera[]
}>({ sid: '', data: null, loading: false, error: '', ocupado: false, archivos: {}, mensaje: { borrador: '', propuesta: '', pedido: false }, papelera: [] })

export interface IndiceApi {
  estado: (sid: string) => Promise<EstadoIndice>
  archivo: (sid: string, path: string, lado: Lado) => Promise<ArchivoHunks>
  preparar: (sid: string, firma: string, items: ItemIndice[]) => Promise<void>
  sacar: (sid: string, firma: string, items: ItemIndice[]) => Promise<void>
  commit: (sid: string, firma: string, mensaje: string, confirmo?: string) => Promise<ResultadoCommit>
  mensaje: (sid: string) => Promise<{ borrador: string; propuesta: string }>
  pedir: (sid: string, id: string) => Promise<void>
  descartar: (sid: string, firma: string, items: ItemIndice[]) => Promise<string>
  papelera: (sid: string) => Promise<EntradaPapelera[]>
  restaurar: (sid: string, id: string) => Promise<void>
}

let fuente: IndiceApi = {
  estado: (...a) => api.getIndice(...a),
  archivo: (...a) => api.getIndiceArchivo(...a),
  preparar: (...a) => api.preparar(...a),
  sacar: (...a) => api.sacar(...a),
  commit: (...a) => api.commitear(...a),
  mensaje: (...a) => api.getMensaje(...a),
  pedir: (...a) => api.pedirMensaje(...a),
  descartar: (...a) => api.descartar(...a),
  papelera: (...a) => api.getPapelera(...a),
  restaurar: (...a) => api.restaurar(...a),
}

export function setIndiceApi(f: Partial<IndiceApi>): void {
  fuente = { ...fuente, ...f }
}

let seq = 0
const detalle = (e: unknown, fallo: string) => (e instanceof ApiError && e.detail ? e.detail : fallo)
export const claveArchivo = (lado: Lado, path: string) => `${lado}:${path}`

export async function cargarIndice(sid: string): Promise<void> {
  const mine = ++seq
  if (indice.sid !== sid) {
    indice.sid = sid
    indice.data = null
    indice.archivos = {}
    indice.mensaje = { borrador: '', propuesta: '', pedido: false }
    indice.papelera = []
  }
  indice.loading = true
  try {
    const data = await fuente.estado(sid)
    if (mine !== seq) return
    if (indice.data?.firma !== data.firma) indice.archivos = {}
    indice.data = data
    indice.error = ''
  } catch (e) {
    if (mine === seq) indice.error = detalle(e, tr('compartido.indice.leer'))
  } finally {
    if (mine === seq) indice.loading = false
  }
}

export async function abrirArchivo(lado: Lado, path: string, forzar = false): Promise<void> {
  const k = claveArchivo(lado, path)
  const ya = indice.archivos[k]
  if (ya && !forzar && (ya.loading || !ya.error)) return
  const sid = indice.sid
  const mine = seq
  indice.archivos[k] = { loading: true, error: '', data: ya?.data ?? null }
  try {
    const data = await fuente.archivo(sid, path, lado)
    if (mine === seq) indice.archivos[k] = { loading: false, error: '', data }
  } catch (e) {
    if (mine === seq) indice.archivos[k] = { loading: false, error: detalle(e, tr('compartido.indice.archivo')), data: null }
  } finally {
    if (mine !== seq && indice.archivos[k]?.loading) delete indice.archivos[k]
  }
}

/** Escribe y siempre vuelve a leer: si el servidor rechazó por firma vieja, lo nuevo queda a la vista. */
async function escribir<T>(accion: (sid: string, firma: string) => Promise<T>, fallo: string): Promise<T | null> {
  const sid = indice.sid
  const firma = indice.data?.firma
  if (!sid || !firma || indice.ocupado) return null
  indice.ocupado = true
  indice.error = ''
  let error = ''
  try {
    return await accion(sid, firma)
  } catch (e) {
    error = detalle(e, fallo)
    return null
  } finally {
    indice.ocupado = false
    if (indice.sid === sid) await cargarIndice(sid)
    // La recarga limpia el error de lectura; el motivo del rechazo tiene que quedar a la vista.
    if (error && indice.sid === sid) indice.error = error
  }
}

export async function mover(accion: 'preparar' | 'sacar', items: ItemIndice[]): Promise<boolean> {
  if (!items.length) return false
  const f = accion === 'preparar' ? fuente.preparar : fuente.sacar
  const r = await escribir(async (sid, firma) => { await f(sid, firma, items); return true }, tr(accion === 'preparar' ? 'compartido.indice.preparar' : 'compartido.indice.sacar'))
  return r === true
}

export async function commitearIndice(mensaje: string, confirmoRama?: string): Promise<ResultadoCommit | null> {
  const r = await escribir((sid, firma) => fuente.commit(sid, firma, mensaje, confirmoRama), tr('compartido.indice.commit'))
  if (r) indice.mensaje = { borrador: '', propuesta: '', pedido: false }
  return r
}

export interface Descarte {
  sid: string
  id: string
}

/** Descarta (siempre a la papelera del servidor) y devuelve sesión + id para Deshacer, o null si no se pudo. */
export async function descartarIndice(items: ItemIndice[]): Promise<Descarte | null> {
  if (!items.length) return null
  const r = await escribir(async (sid, firma) => ({ sid, id: await fuente.descartar(sid, firma, items) }), tr('compartido.indice.descartar'))
  await cargarPapelera()
  return r?.id ? r : null
}

/**
 * Deshacer del aviso: va a la sesión del descarte aunque Ando ya esté en otra vista o sesión, y no espera a que
 * se libere `ocupado` (el servidor serializa por repo). Si falla, el motivo sale en un aviso visible en cualquier lado.
 */
export async function deshacerDescarte(d: Descarte): Promise<boolean> {
  let ok = true
  try {
    await fuente.restaurar(d.sid, d.id)
  } catch (e) {
    ok = false
    avisarAccion({ texto: detalle(e, tr('compartido.indice.deshacer')) })
  }
  if (indice.sid === d.sid) {
    await Promise.all([cargarIndice(d.sid), cargarPapelera()])
  }
  return ok
}

export async function cargarPapelera(): Promise<void> {
  const sid = indice.sid
  if (!sid) return
  try {
    const p = await fuente.papelera(sid)
    if (indice.sid === sid) indice.papelera = p
  } catch {
    /* sin lista igual se puede deshacer desde el aviso */
  }
}

/** Devuelve una entrada de la papelera a su lugar. No lleva firma: el servidor comprueba que encaje. */
export async function restaurarPapelera(id: string): Promise<boolean> {
  const sid = indice.sid
  if (!sid || indice.ocupado) return false
  indice.ocupado = true
  indice.error = ''
  let error = ''
  try {
    await fuente.restaurar(sid, id)
    return true
  } catch (e) {
    error = detalle(e, tr('compartido.indice.devolver'))
    return false
  } finally {
    indice.ocupado = false
    if (indice.sid === sid) {
      await Promise.all([cargarIndice(sid), cargarPapelera()])
      if (error) indice.error = error
    }
  }
}

export async function cargarMensaje(): Promise<void> {
  const sid = indice.sid
  if (!sid) return
  try {
    const m = await fuente.mensaje(sid)
    if (indice.sid === sid) indice.mensaje = { ...indice.mensaje, borrador: m.borrador, propuesta: m.propuesta }
  } catch {
    /* sin borrador se escribe a mano */
  }
}

function idPedido(): string {
  const b = new Uint8Array(8)
  crypto.getRandomValues(b)
  return 'm' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

export async function pedirMensajeSesion(): Promise<boolean> {
  const sid = indice.sid
  if (!sid) return false
  indice.error = ''
  try {
    await fuente.pedir(sid, idPedido())
    indice.mensaje.pedido = true
    return true
  } catch (e) {
    indice.error = detalle(e, tr('compartido.indice.pedir'))
    return false
  }
}

export function limpiarIndice(): void {
  seq++
  indice.sid = ''
  indice.data = null
  indice.loading = false
  indice.error = ''
  indice.ocupado = false
  indice.archivos = {}
  indice.mensaje = { borrador: '', propuesta: '', pedido: false }
  indice.papelera = []
}
