import { t as tr } from '../i18n'
import { reactive } from 'vue'
import * as api from '../api/cambiosApi'
import type { ArchivoDiff, Cambios, Consulta } from '../api/cambiosApi'
import { ApiError } from '../api/types'

export interface DiffCargado {
  diff: string
  truncado: boolean
  loading: boolean
  error: string
}

export const cambios = reactive<{
  sid: string
  data: Cambios | null
  loading: boolean
  error: string
  alcance: string
  /** La firma del servidor cambió desde la última carga: se ofrece Actualizar, no se recarga solo. */
  nuevos: boolean
  diffs: Record<string, DiffCargado>
}>({ sid: '', data: null, loading: false, error: '', alcance: 'todo', nuevos: false, diffs: {} })

export interface CambiosApi {
  cambios: (sid: string, q?: Consulta) => Promise<Cambios>
  archivo: (sid: string, path: string, q?: Consulta) => Promise<ArchivoDiff>
  firma: (sid: string, q?: Consulta) => Promise<string>
  base: (sid: string, base: string | null) => Promise<void>
}

let fuente: CambiosApi = {
  cambios: (...a) => api.getCambios(...a),
  archivo: (...a) => api.getArchivo(...a),
  firma: (...a) => api.getFirma(...a),
  base: (...a) => api.putBase(...a),
}

export function setCambiosApi(f: Partial<CambiosApi>): void {
  fuente = { ...fuente, ...f }
}

let seq = 0
/** Último pedido de diff por archivo: solo ese puede limpiar su carga si llega viejo. */
const ultimoPedido: Record<string, number> = {}
/** El alcance quedó en "sin commitear" porque no había base, no porque se eligió: se vuelve a pedir Todo. */
let alcanceForzado = false
const detalle = (e: unknown, fallo: string) => (e instanceof ApiError && e.detail ? e.detail : fallo)
const consulta = (): Consulta => ({ alcance: cambios.alcance, ...(cambios.data?.base ? { base: cambios.data.base } : {}) })

export async function cargarCambios(sid: string, refrescar = false): Promise<void> {
  const mine = ++seq
  if (cambios.sid !== sid) {
    cambios.sid = sid
    cambios.data = null
    cambios.alcance = 'todo'
    cambios.diffs = {}
    cambios.nuevos = false
    alcanceForzado = false
  }
  cambios.loading = true
  cambios.error = ''
  const alcance = alcanceForzado ? 'todo' : cambios.alcance
  try {
    const data = await fuente.cambios(sid, { refrescar, alcance })
    if (mine !== seq) return
    const antes = cambios.data
    if (!antes || antes.firma !== data.firma || antes.base !== data.base || antes.alcance !== data.alcance) cambios.diffs = {}
    cambios.data = data
    cambios.nuevos = false
    // Sin base el servidor cae a "sin commitear": el control muestra lo que realmente se ve.
    alcanceForzado = alcance === 'todo' && data.alcance === 'sin_commitear'
    cambios.alcance = alcanceForzado ? data.alcance : alcance
  } catch (e) {
    if (mine === seq) cambios.error = detalle(e, tr('compartido.cambios.leer'))
  } finally {
    if (mine === seq) cambios.loading = false
  }
}

export async function cargarArchivo(path: string, forzar = false): Promise<void> {
  const ya = cambios.diffs[path]
  if (ya && !forzar && (ya.loading || !ya.error)) return
  const sid = cambios.sid
  const mine = seq
  const pedido = (ultimoPedido[path] = (ultimoPedido[path] ?? 0) + 1)
  cambios.diffs[path] = { diff: ya?.diff ?? '', truncado: ya?.truncado ?? false, loading: true, error: '' }
  try {
    const r = await fuente.archivo(sid, path, consulta())
    if (mine === seq) cambios.diffs[path] = { diff: r.diff, truncado: r.truncado, loading: false, error: '' }
  } catch (e) {
    if (mine === seq) cambios.diffs[path] = { diff: '', truncado: false, loading: false, error: detalle(e, tr('compartido.cambios.diff')) }
  } finally {
    // Respuesta vieja (la lista se recargó en el medio): sin esto el archivo queda cargando para siempre.
    if (mine !== seq && ultimoPedido[path] === pedido && cambios.diffs[path]?.loading) delete cambios.diffs[path]
  }
}

export async function elegirAlcance(alcance: string): Promise<void> {
  if (!cambios.sid) return
  cambios.alcance = alcance
  alcanceForzado = false
  await cargarCambios(cambios.sid)
}

/** `null` vuelve a la automática. La elección se guarda en el servidor, por repo. */
export async function elegirBase(base: string | null): Promise<void> {
  const sid = cambios.sid
  if (!sid) return
  try {
    await fuente.base(sid, base)
  } catch (e) {
    cambios.error = detalle(e, tr('compartido.cambios.base'))
    return
  }
  await cargarCambios(sid, true)
}

/** Pregunta solo la firma; si cambió, marca `nuevos`. Nunca recarga ni muestra errores. */
export async function revisarFirma(): Promise<void> {
  const data = cambios.data
  if (!data || !cambios.sid || cambios.loading) return
  const mine = seq
  try {
    const f = await fuente.firma(cambios.sid, consulta())
    if (mine === seq && f && f !== data.firma) cambios.nuevos = true
  } catch {
    /* es solo un aviso: si falla, no se muestra nada */
  }
}

export function limpiarCambios(): void {
  seq++
  cambios.sid = ''
  cambios.data = null
  cambios.loading = false
  cambios.error = ''
  cambios.alcance = 'todo'
  alcanceForzado = false
  cambios.nuevos = false
  cambios.diffs = {}
}
