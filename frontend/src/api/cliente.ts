import { ApiError, type CloseBlocker, type ConfianzaPreparar } from './types'
import { normalizeBlockers } from './normalize'
import { seCorto } from '../lib/errores'
import { tracked } from '../lib/update'
import { idioma } from '../i18n'

/**
 * Único lugar donde se hace `fetch` contra la API de Colmena (salvo el aviso de presencia, que va con
 * keepalive y sin seguimiento: ver api/http.ts). Los clientes por área (mrs, push, horas…) piden por acá.
 */

export const SESION_VENCIDA = 'La sesión venció, volvé a entrar'

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export interface OpcionesPedido {
  /** fetch inyectable: los tests y las pantallas que lo reciben por parámetro. */
  f?: typeof fetch
  /**
   * Detalle de respaldo si el servidor no manda uno (el 401 usa SESION_VENCIDA). Sin esto, el detalle es el
   * texto HTTP y el error queda marcado `sinCuerpo`, para que mensajeError ponga un texto general.
   */
  fallo?: string
  /** Toma `error` del cuerpo como detalle cuando no hay `detail` (lo hacían kit y entornos; el resto no). */
  motivoError?: boolean
  /**
   * Telemetría que no debe cerrar la sesión ni contar como trabajo en curso: un 401 no lleva al PIN
   * y el pedido no se sigue con `tracked`.
   */
  sinPin?: boolean
}

/** Cabecera con la que el servidor sabe en qué idioma contestar sus textos (errores, avisos). */
export const CABECERA_IDIOMA = 'X-Colmena-Idioma'

function conIdioma(h: HeadersInit | undefined): Record<string, string> {
  const base: Record<string, string> =
    h instanceof Headers ? Object.fromEntries(h.entries()) : Array.isArray(h) ? Object.fromEntries(h) : { ...(h ?? {}) }
  return { ...base, [CABECERA_IDIOMA]: idioma.value }
}

let alNoAutorizado: (() => void) | null = null

/** Qué hacer cuando la API contesta 401 a un cliente por área (ir al PIN). Lo registra createHttpApi. */
export function alPerderSesion(fn: (() => void) | null): void {
  alNoAutorizado = fn
}

function normalizarConfianza(c: Record<string, unknown>): ConfianzaPreparar {
  const o = (v: unknown) => (typeof v === 'string' ? v : null)
  return {
    repo: str(c.repo),
    base: str(c.base),
    origen: str(c.origen),
    setup_toml: str(c.setup_toml),
    setup_sha256: str(c.setup_sha256),
    script: o(c.script),
    script_contenido: o(c.script_contenido),
    script_sha256: o(c.script_sha256),
    copiar: Array.isArray(c.copiar) ? c.copiar.filter((x): x is string => typeof x === 'string') : [],
    puertos: typeof c.puertos === 'number' ? c.puertos : 0,
    docker: c.docker === true,
  }
}

type CuerpoError = { detail: string; bloqueantes: CloseBlocker[]; sinCuerpo: boolean; codigo?: string; confianza?: ConfianzaPreparar; original?: string }

async function errorBody(res: Response, fallo: string | undefined, motivoError: boolean): Promise<CuerpoError> {
  try {
    const body = await res.json()
    const motivo = typeof body?.detail === 'string' ? body.detail : motivoError && typeof body?.error === 'string' ? body.error : null
    if (motivo !== null) {
      const conf = body.codigo === 'requiere_confianza' && body.confianza && typeof body.confianza === 'object' ? body.confianza : undefined
      const extra = conf
        ? { codigo: 'requiere_confianza', confianza: normalizarConfianza(conf) }
        : body.codigo === 'confirmar_colmena' ? { codigo: 'confirmar_colmena' } : {}
      const original = typeof body.detail_original === 'string' && typeof body.detail === 'string' ? body.detail_original : motivo
      return { detail: motivo, bloqueantes: normalizeBlockers(body.bloqueantes), sinCuerpo: false, original, ...extra }
    }
    // El código puede venir dentro de un detail con forma de objeto ({detail: {codigo, mensaje}}).
    const dentro = body?.detail?.codigo
    if (typeof dentro === 'string') return { ...sinDetalle(res, fallo), codigo: dentro }
  } catch {
    /* not json */
  }
  return sinDetalle(res, fallo)
}

function sinDetalle(res: Response, fallo: string | undefined): CuerpoError {
  if (fallo === undefined) return { detail: res.statusText || `HTTP ${res.status}`, bloqueantes: [], sinCuerpo: true }
  return { detail: res.status === 401 ? SESION_VENCIDA : fallo, bloqueantes: [], sinCuerpo: false }
}

/**
 * El pedido en crudo: si no hay red, el rechazo de fetch (TypeError) sale tal cual; si el servidor contesta
 * con error, un ApiError. Las mutaciones cuentan como trabajo en curso (la pantalla no se recarga sola).
 * Lo usa el cliente principal, que ya maneja el 401 con su propio guard.
 */
export async function request(path: string, init: RequestInit = {}, o: OpcionesPedido = {}): Promise<Response> {
  const send = (o.f ?? fetch)(path, {
    credentials: 'same-origin',
    ...init,
    headers: conIdioma(init.body instanceof FormData ? init.headers : { 'Content-Type': 'application/json', ...(init.headers ?? {}) }),
  })
  const res = await (init.method && init.method !== 'GET' && !o.sinPin ? tracked(send) : send)
  if (!res.ok) {
    const ra = Number(res.headers?.get?.('Retry-After'))
    const { detail, bloqueantes, sinCuerpo, codigo, confianza, original } = await errorBody(res, o.fallo, o.motivoError === true)
    throw new ApiError(res.status, detail, Number.isFinite(ra) && ra > 0 ? ra : null, bloqueantes, sinCuerpo, codigo, confianza, original ?? detail)
  }
  return res
}

/** Para los clientes por área: igual que `request`, más un 401 que lleva al PIN y una red caída como ApiError(0, seCorto()).*/
export async function pedir(path: string, init: RequestInit = {}, o: OpcionesPedido = {}): Promise<Response> {
  try {
    return await request(path, init, o)
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 401 && !o.sinPin) alNoAutorizado?.()
      throw e
    }
    throw new ApiError(0, seCorto())
  }
}

/** Como `pedir` pero sin convertir la red caída: para quien distingue TypeError (sin conexión) de un error del servidor. */
export async function pedirCrudo(path: string, init: RequestInit = {}, o: OpcionesPedido = {}): Promise<Response> {
  try {
    return await request(path, init, o)
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && !o.sinPin) alNoAutorizado?.()
    throw e
  }
}
