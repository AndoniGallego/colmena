import { reactive } from 'vue'
import { getPendientes, putPendientes } from '../api/cambiosApi'
import { postComentariosDiff } from '../api/comentariosApi'
import { ApiError } from '../api/types'
import type { ComentarioDiff, RegistroPendiente } from '../lib/diffComentarios'
import { MAX_COMENTARIOS, unirPendientes } from '../lib/diffComentarios'
import { CLAVES, guardarJson, leerJson } from '../lib/storage'

const YA_SE_MANDO = 'Ya se mandó'
const OP_RE = /^[A-Za-z0-9_-]{8,64}$/
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
/** Lo que puede juntarse entre dispositivos (igual que el servidor); se manda de a MAX_COMENTARIOS. */
const MAX_UNIDOS = 2 * MAX_COMENTARIOS

type Fase = 'idle' | 'enviando' | 'error' | 'ok'
type Lapida = Extract<RegistroPendiente, { estado: 'borrado' | 'mandado' }>

export const diffComentarios = reactive<{
  porSesion: Record<string, ComentarioDiff[]>
  estado: Record<string, { fase: Fase; error: string; original?: string }>
}>({ porSesion: {}, estado: {} })

const ops: Record<string, string> = {}
/** Borrados y mandados recordados por sesión, para que otro dispositivo no los resucite. */
const lapidas: Record<string, Lapida[]> = {}
let api: typeof postComentariosDiff = postComentariosDiff

let servidor: { get: typeof getPendientes; put: typeof putPendientes } = { get: getPendientes, put: putPendientes }
/** Sesiones cuyos pendientes ya se leyeron del servidor: desde ahí cada cambio se guarda allá. */
const sincronizadas = new Set<string>()
/** Un solo PUT en vuelo por sesión; si hubo cambios mientras tanto, se reenvía al terminar. */
const subiendo = new Set<string>()
const sucias = new Set<string>()

export function setComentariosApi(f: typeof api): void {
  api = f
}

export function setPendientesApi(f: typeof servidor): void {
  servidor = f
}

/** Para tests: olvida todo lo de este navegador (pendientes, lápidas, ids de operación). */
export function reiniciarPendientes(): void {
  for (const m of [diffComentarios.porSesion, diffComentarios.estado, ops, lapidas]) for (const k of Object.keys(m)) delete (m as Record<string, unknown>)[k]
  sincronizadas.clear()
  subiendo.clear()
  sucias.clear()
}

const entero = (v: unknown) => Number.isInteger(v) && (v as number) >= 0

/** Valida registros que vienen de afuera (servidor o storage); los pendientes sin versión cuentan como 0. */
function registros(lista: unknown[]): RegistroPendiente[] {
  const out: RegistroPendiente[] = []
  for (const r of lista) {
    if (!r || typeof r !== 'object') continue
    const c = r as Record<string, unknown>
    if (typeof c.id !== 'string' || !ID_RE.test(c.id)) continue
    const actualizado = entero(c.actualizado) ? (c.actualizado as number) : 0
    const estado = c.estado ?? 'pendiente'
    if (estado === 'borrado' || estado === 'mandado') {
      out.push({ id: c.id, actualizado, estado })
      continue
    }
    if (estado !== 'pendiente') continue
    if (typeof c.path !== 'string' || typeof c.texto !== 'string' || (c.lado !== 'nuevo' && c.lado !== 'viejo')) continue
    if (!Number.isInteger(c.desde) || !Number.isInteger(c.hasta)) continue
    out.push({
      id: c.id, path: c.path, lado: c.lado, desde: c.desde as number, hasta: c.hasta as number,
      fragmento: typeof c.fragmento === 'string' ? c.fragmento : '', texto: c.texto, actualizado, estado: 'pendiente',
    })
  }
  return out
}

function registrosDe(sid: string): RegistroPendiente[] {
  const activos = (diffComentarios.porSesion[sid] ?? []).map(
    (c) => ({ ...c, actualizado: c.actualizado ?? 0, estado: 'pendiente' as const }),
  )
  return [...activos, ...(lapidas[sid] ?? [])]
}

const idsActivos = (sid: string) => (diffComentarios.porSesion[sid] ?? []).map((c) => c.id).join(',')

/** Deja en la sesión la unión de lo local con `lista`. Devuelve si cambió qué pendientes hay. */
function fijar(sid: string, lista: RegistroPendiente[]): boolean {
  const antes = idsActivos(sid)
  const activos: ComentarioDiff[] = []
  const muertas: Lapida[] = []
  for (const r of lista) {
    if (r.estado === 'pendiente') {
      const { estado: _e, ...c } = r
      activos.push(c)
    } else muertas.push(r)
  }
  if (activos.length) diffComentarios.porSesion[sid] = activos.slice(0, MAX_UNIDOS)
  else delete diffComentarios.porSesion[sid]
  if (muertas.length) lapidas[sid] = muertas
  else delete lapidas[sid]
  return idsActivos(sid) !== antes
}

function aplicar(sid: string, remoto: unknown[]): void {
  const cambio = fijar(sid, unirPendientes(registrosDe(sid), registros(remoto)))
  // El id de operación vale para una lista concreta: si llegaron o se fueron pendientes, se arma otro.
  if (cambio && faseDe(sid).fase !== 'enviando') delete ops[sid]
  guardarLocal()
}

function subir(sid: string): void {
  if (!sincronizadas.has(sid)) return
  if (subiendo.has(sid)) {
    sucias.add(sid)
    return
  }
  subiendo.add(sid)
  sucias.delete(sid)
  const lista = registrosDe(sid)
  const op = diffComentarios.porSesion[sid]?.length ? ops[sid] ?? '' : ''
  servidor
    .put(sid, lista, op)
    .then((r) => {
      if (r) aplicar(sid, r.comentarios)
    })
    .catch(() => {
      /* queda en este navegador; se reintenta con el próximo cambio o al sincronizar */
    })
    .finally(() => {
      subiendo.delete(sid)
      if (sucias.has(sid)) subir(sid)
    })
}

/** Une los pendientes del servidor con los de acá (para empezar en el celu y terminar en la PC) y sube la unión. */
export async function sincronizar(sid: string): Promise<void> {
  let remoto: { comentarios: unknown[]; op: string }
  try {
    remoto = await servidor.get(sid)
  } catch {
    return
  }
  if (faseDe(sid).fase === 'enviando') return
  sincronizadas.add(sid)
  const habiaLocal = registrosDe(sid).length > 0
  const sinPendientes = !diffComentarios.porSesion[sid]?.length
  aplicar(sid, remoto.comentarios)
  if (sinPendientes && !ops[sid] && OP_RE.test(remoto.op)) ops[sid] = remoto.op
  guardarLocal()
  if (habiaLocal) subir(sid)
}

function cargar(): void {
  try {
    const crudo = (leerJson(CLAVES.comentariosDiff) ?? {}) as Record<string, any>
    const raw = crudo && typeof crudo === 'object' && !Array.isArray(crudo) && crudo.lista && typeof crudo.lista === 'object' ? crudo : { lista: crudo, ops: {} }
    const muertas = raw.lapidas && typeof raw.lapidas === 'object' ? (raw.lapidas as Record<string, unknown>) : {}
    const sids = new Set([...Object.keys(raw.lista as Record<string, unknown>), ...Object.keys(muertas)])
    for (const sid of sids) {
      const lista = (raw.lista as Record<string, unknown>)[sid]
      const tumbas = muertas[sid]
      const pend = registros(Array.isArray(lista) ? lista : []).filter((r) => r.estado === 'pendiente')
      const lap = registros(Array.isArray(tumbas) ? tumbas : []).filter((r) => r.estado !== 'pendiente')
      fijar(sid, unirPendientes(pend, lap))
      const op = raw.ops?.[sid]
      if (diffComentarios.porSesion[sid] && typeof op === 'string' && OP_RE.test(op)) ops[sid] = op
    }
  } catch {
    /* storage ilegible: se arranca vacío */
  }
}

function guardar(sid?: string) {
  guardarLocal()
  if (sid) subir(sid)
}

function guardarLocal() {
  guardarJson(CLAVES.comentariosDiff, { lista: diffComentarios.porSesion, ops, lapidas })
}

const tocado = (sid: string) => {
  // Con un envío en vuelo no se toca la fase ni el id: así no se rehabilita Mandar ni se reenvía con otro id.
  if (faseDe(sid).fase !== 'enviando') {
    delete ops[sid]
    diffComentarios.estado[sid] = { fase: 'idle', error: '' }
  }
  if (!diffComentarios.porSesion[sid]?.length) delete diffComentarios.porSesion[sid]
  guardar(sid)
}

const nuevoId = (prefijo: string) => `${prefijo}${crypto.randomUUID().replace(/-/g, '')}`.slice(0, 32)
/** Siempre más nuevo que la versión anterior, aunque el reloj de este dispositivo esté atrasado. */
const ahora = (previo = 0) => Math.max(Date.now(), previo + 1)

export const pendientes = (sid: string): ComentarioDiff[] => diffComentarios.porSesion[sid] ?? []
export const faseDe = (sid: string) => diffComentarios.estado[sid] ?? { fase: 'idle' as Fase, error: '' }

/** Devuelve el comentario agregado, o null si ya hay MAX_COMENTARIOS. */
export function agregar(sid: string, c: Omit<ComentarioDiff, 'id'>): ComentarioDiff | null {
  const lista = diffComentarios.porSesion[sid] ?? []
  if (lista.length >= MAX_COMENTARIOS) return null
  const nuevo = { ...c, id: nuevoId('c'), actualizado: ahora() }
  diffComentarios.porSesion[sid] = [...lista, nuevo]
  tocado(sid)
  return nuevo
}

export function editar(sid: string, id: string, texto: string): void {
  const lista = diffComentarios.porSesion[sid]
  if (!lista) return
  diffComentarios.porSesion[sid] = lista.map((c) => (c.id === id ? { ...c, texto, actualizado: ahora(c.actualizado) } : c))
  tocado(sid)
}

function enterrar(sid: string, ids: Set<string>, estado: Lapida['estado']): void {
  const lista = diffComentarios.porSesion[sid] ?? []
  const nuevas: Lapida[] = lista.filter((c) => ids.has(c.id)).map((c) => ({ id: c.id, actualizado: ahora(c.actualizado), estado }))
  // Un mandado que ya no está en la lista (lo borró otro dispositivo en el medio) igual queda marcado.
  for (const id of ids) if (!nuevas.some((l) => l.id === id) && estado === 'mandado') nuevas.push({ id, actualizado: ahora(), estado })
  fijar(sid, unirPendientes(registrosDe(sid), nuevas))
}

export function quitar(sid: string, id: string): void {
  if (!diffComentarios.porSesion[sid]?.some((c) => c.id === id)) return
  enterrar(sid, new Set([id]), 'borrado')
  tocado(sid)
}

/** Manda la tanda en un solo mensaje. El id de operación se reusa mientras la lista no cambie. */
export interface ContextoEnvio {
  head: string
  base: string
  alcance: string
}

export async function mandar(sid: string, ctx: ContextoEnvio = { head: '', base: '', alcance: 'todo' }): Promise<boolean> {
  const lista = pendientes(sid).slice(0, MAX_COMENTARIOS)
  if (!lista.length || faseDe(sid).fase === 'enviando') return false
  const id = (ops[sid] ??= nuevoId('cd'))
  const idsEnviados = new Set(lista.map((c) => c.id))
  guardar(sid)
  diffComentarios.estado[sid] = { fase: 'enviando', error: '' }
  try {
    await api(sid, {
      id,
      comentarios: lista.map(({ path, lado, desde, hasta, fragmento, texto }) => ({ path, lado, desde, hasta, fragmento, texto })),
      head: ctx.head,
      ...(ctx.base ? { base: ctx.base } : {}),
      alcance: ctx.alcance,
      ids: [...idsEnviados],
    })
  } catch (e) {
    const repetido = e instanceof ApiError && e.status === 409 && e.original.startsWith(YA_SE_MANDO)
    if (!repetido) {
      diffComentarios.estado[sid] = {
        fase: 'error',
        error: e instanceof ApiError && e.detail ? e.detail : 'No pude mandar los comentarios',
        ...(e instanceof ApiError ? { original: e.original } : {}),
      }
      return false
    }
  }
  delete ops[sid]
  enterrar(sid, idsEnviados, 'mandado')
  diffComentarios.estado[sid] = { fase: 'ok', error: '' }
  guardar(sid)
  return true
}

cargar()
