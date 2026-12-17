import { pedirCrudo } from './cliente'
import type { SubscribeRequest } from '../lib/push'

export type AvisoPruebaDestino = 'notch' | 'celu'

/** Modo foco: `hasta` en segundos epoch (null si no tiene hora de fin); `retenidos`, los «terminó» guardados. */
export interface EstadoFoco {
  activo: boolean
  hasta: number | null
  retenidos: number
  resumen?: { n: number; nombres: string[] }
}

export function normalizarFoco(raw: unknown): EstadoFoco {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out: EstadoFoco = {
    activo: r.activo === true,
    hasta: typeof r.hasta === 'number' && Number.isFinite(r.hasta) ? r.hasta : null,
    retenidos: typeof r.retenidos === 'number' && r.retenidos > 0 ? Math.floor(r.retenidos) : 0,
  }
  const res = r.resumen as Record<string, unknown> | undefined
  if (res && typeof res === 'object' && typeof res.n === 'number') {
    out.resumen = { n: res.n, nombres: Array.isArray(res.nombres) ? res.nombres.filter((x): x is string => typeof x === 'string').slice(0, 50) : [] }
  }
  return out
}

export interface PushApi {
  key(): Promise<string>
  subscribe(body: SubscribeRequest): Promise<void>
  unsubscribe(endpoint: string): Promise<void>
  test(endpoint: string): Promise<void>
  testCierre(endpoint: string): Promise<void>
  probarAviso(kind: string, destino: AvisoPruebaDestino): Promise<void>
  foco(): Promise<EstadoFoco>
  /** `tzMin`: minutos de la zona del navegador respecto de UTC, para que la hora sea la de su reloj. */
  ponerFoco(activo: boolean, hasta?: string, tzMin?: number): Promise<EstadoFoco>
  resumenVisto(): Promise<void>
}

export async function call(path: string, body?: unknown): Promise<any> {
  const res = await pedirCrudo(path, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
  return res.json()
}

export const httpPushApi: PushApi = {
  key: async () => String((await call('/api/push/key')).key ?? ''),
  subscribe: async (body) => void (await call('/api/push/subscribe', body)),
  unsubscribe: async (endpoint) => void (await call('/api/push/unsubscribe', { endpoint })),
  test: async (endpoint) => void (await call('/api/push/test', { endpoint })),
  testCierre: async (endpoint) => void (await call('/api/push/cierre/test', { endpoint })),
  probarAviso: async (kind, destino) => void (await call('/api/avisos/prueba', { kind, destino })),
  foco: async () => normalizarFoco(await call('/api/avisos/foco')),
  ponerFoco: async (activo, hasta, tzMin) =>
    normalizarFoco(await call('/api/avisos/foco', hasta ? { activo, hasta, ...(tzMin === undefined ? {} : { tz_min: tzMin }) } : { activo })),
  resumenVisto: async () => void (await call('/api/avisos/foco/resumen-visto', {})),
}
