import type { AvisoNotch, KindNotch } from './notchAvisos'
import type { SesionNotch } from './notchCeldas'
import type { FormaRespuesta } from './notchRespuesta'
import { SESION_RE, type PayloadToast } from './notchPuente'

/** Un aviso del notch sin atender este tiempo sale también como aviso de Windows. */
export const ESCALAR_MS = 20_000
/** Antes de escalar se carga la respuesta de esa sesión, para que el toast traiga sus botones. */
export const PRECARGA_MS = 3_000
/** Terminó no sale como toast: queda en el centro de avisos. */
export const KINDS_TOAST: ReadonlySet<KindNotch> = new Set(['asks', 'blocked', 'pestana'])
const MAX_OPCIONES = 3

/** Lo que el notch le manda a la app para mostrar un toast; el XML lo arma la app con el texto escapado. */
export type { PayloadToast }

export type AccionToastTipo = 'abrir' | 'aprobar' | 'opcion' | 'responder' | 'aceptar' | 'rechazar'

/** Lo que vuelve de la app cuando tocan un toast o uno de sus botones. */
export interface AccionToast {
  accion: AccionToastTipo
  aviso_id: number
  sid?: string
  ref?: string
  opcion?: number
  texto?: string
  pedido?: string
}

export type Resolucion =
  | { tipo: 'permiso' }
  | { tipo: 'opcion'; i: number }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'pedido'; accion: 'aceptar' | 'rechazar'; pedidoId: string }
  | { tipo: 'abrir'; sid: string | null; vencido: boolean }

export interface MostradoToast {
  avisoId: number
  /** Tag del aviso en el back: llega en `avisosLeidosEvent` cuando se lee. */
  tag: string
  kind: KindNotch
}

export function debeEscalar(aviso: AvisoNotch, ctx: { resuelto: boolean; leido: boolean; edadMs: number }): boolean {
  return KINDS_TOAST.has(aviso.kind) && !ctx.resuelto && !ctx.leido && ctx.edadMs >= ESCALAR_MS
}

/** Un toast por sesión; un pedido de pestaña sin sesión de origen va por su pedido. */
export function claveToast(a: Pick<AvisoNotch, 'session_id' | 'pedido'>): string {
  return a.session_id || a.pedido || ''
}

/** Abrir desde el toast solo lo que se abre sin más: los de Colmena piden la tarjeta roja y los cierres, ver qué se cierra. */
export function pedidoAbribleDesdeToast(p: { colmena?: boolean; cierre?: unknown } | undefined): boolean {
  return !!p && !p.colmena && !p.cierre
}

export function toastDesde(
  aviso: AvisoNotch,
  ctx: { forma: FormaRespuesta | null; huella: string | null; pedidoAbrible?: boolean },
): PayloadToast {
  const p: PayloadToast = {
    aviso_id: aviso.id,
    kind: aviso.kind,
    sid: aviso.session_id,
    titulo: aviso.titulo,
    cuerpo: aviso.cuerpo,
    opciones: [],
    libre: false,
    aprobar: false,
  }
  const { forma, huella } = ctx
  if (aviso.kind === 'pestana') {
    if (aviso.pedido) p.pedido = aviso.pedido
    p.aprobar = !!aviso.pedido && !!ctx.pedidoAbrible
    return p
  }
  if (!forma || !huella) return p
  if (aviso.kind === 'blocked' && forma.tipo === 'permiso') {
    p.cuerpo = forma.detalle ? `${forma.titulo}: ${forma.detalle}` : forma.titulo
    p.aprobar = forma.puedePermitir
    p.ref = huella
  } else if (aviso.kind === 'asks' && forma.tipo === 'opciones') {
    if (forma.pregunta) p.cuerpo = forma.pregunta
    // Con más de 3 opciones, mostrar solo algunas confunde: se contesta por texto o en Colmena.
    p.opciones = forma.opciones.length <= MAX_OPCIONES ? [...forma.opciones] : []
    p.libre = forma.otro || forma.via === 'sesion'
    p.ref = huella
  }
  return p
}

const ACCIONES: ReadonlySet<string> = new Set(['abrir', 'aprobar', 'opcion', 'responder', 'aceptar', 'rechazar'])
const PEDIDO_RE = /^[A-Za-z0-9-]{1,64}$/

const texto = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** Valida el payload del evento `toast-accion`; `null` si algo no cierra. */
export function leerAccionToast(raw: unknown): AccionToast | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.accion !== 'string' || !ACCIONES.has(r.accion)) return null
  if (typeof r.aviso_id !== 'number' || !Number.isSafeInteger(r.aviso_id)) return null
  const out: AccionToast = { accion: r.accion as AccionToastTipo, aviso_id: r.aviso_id }
  if (r.sid != null) {
    if (typeof r.sid !== 'string' || !SESION_RE.test(r.sid)) return null
    out.sid = r.sid
  }
  if (r.pedido != null) {
    if (typeof r.pedido !== 'string' || !PEDIDO_RE.test(r.pedido)) return null
    out.pedido = r.pedido
  }
  if (r.ref != null) {
    if (!texto(r.ref) || r.ref.length > 200) return null
    out.ref = r.ref
  }
  if (r.opcion != null) {
    if (typeof r.opcion !== 'number' || !Number.isInteger(r.opcion) || r.opcion < 0 || r.opcion >= MAX_OPCIONES) return null
    out.opcion = r.opcion
  }
  if (r.texto != null) {
    if (!texto(r.texto) || r.texto.length > 4000) return null
    out.texto = r.texto
  }
  return out
}

/**
 * Qué hacer con el clic, comparando con lo que está vigente ahora: si la pregunta, el permiso o el pedido
 * cambiaron, no se resuelve a ciegas y se abre la sesión.
 */
export function accionAResolver(
  acc: AccionToast,
  ctx: { sesion: SesionNotch | undefined; forma: FormaRespuesta | null; huella: string | null; pedidoPendiente: boolean },
): Resolucion {
  const sid = acc.sid ?? null
  const vencido: Resolucion = { tipo: 'abrir', sid, vencido: true }
  if (acc.accion === 'abrir') return { tipo: 'abrir', sid, vencido: false }
  if (acc.accion === 'aceptar' || acc.accion === 'rechazar') {
    return acc.pedido && ctx.pedidoPendiente ? { tipo: 'pedido', accion: acc.accion, pedidoId: acc.pedido } : vencido
  }
  const { sesion, forma, huella } = ctx
  const mismo = !!sesion && sesion.estado === 'te-toca' && !!huella && !!acc.ref && huella === acc.ref
  if (!mismo || !forma) return vencido
  if (acc.accion === 'aprobar') {
    return forma.tipo === 'permiso' && forma.puedePermitir ? { tipo: 'permiso' } : vencido
  }
  if (forma.tipo !== 'opciones') return vencido
  if (acc.accion === 'opcion') {
    const i = acc.opcion
    return i !== undefined && i < forma.opciones.length && forma.opciones.length <= MAX_OPCIONES ? { tipo: 'opcion', i } : vencido
  }
  const libre = forma.otro || forma.via === 'sesion'
  return libre && acc.texto ? { tipo: 'texto', texto: acc.texto } : vencido
}

/** Toasts mostrados que ya no hacen falta: la sesión dejó de esperar, el pedido se resolvió o el aviso se leyó. */
export function clavesAQuitar(
  mostrados: ReadonlyMap<string, MostradoToast>,
  ctx: { teToca: ReadonlySet<string>; leidos: ReadonlySet<string>; pedidoPendiente: (clave: string) => boolean },
): string[] {
  const out: string[] = []
  for (const [clave, m] of mostrados) {
    const leido = !!m.tag && ctx.leidos.has(m.tag)
    const resuelto = m.kind === 'pestana' ? !ctx.pedidoPendiente(clave) : !ctx.teToca.has(clave)
    if (leido || resuelto) out.push(clave)
  }
  return out
}

/** Cuántos tags leídos recuerda el notch: alcanza para los toasts vivos sin crecer para siempre. */
export const TOPE_LEIDOS = 200

/** Suma los tags leídos (el último leído queda al final) y descarta los más viejos por encima del tope. */
export function recordarLeidos(leidos: Set<string>, tags: readonly string[], tope = TOPE_LEIDOS): void {
  for (const t of tags) {
    leidos.delete(t)
    leidos.add(t)
  }
  for (const t of leidos) {
    if (leidos.size <= tope) break
    leidos.delete(t)
  }
}
