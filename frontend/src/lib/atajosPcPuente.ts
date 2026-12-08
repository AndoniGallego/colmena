import { ACCIONES_PC, type AccionPc } from './atajosWindows'
import type { Invoke } from './nudoPuente'

export interface PedidoAtajosPc {
  id: string
  token: string
  accion: AccionPc
  atajo: string
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/
const ATAJO_MAX = 40

type Post = (url: string, body: unknown) => Promise<unknown>
type Listen = (e: string, cb: () => void) => unknown

export function normalizarPedidoAtajosPc(raw: unknown): PedidoAtajosPc | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
  if (typeof o.token !== 'string' || !ID_RE.test(o.token)) return null
  if (typeof o.accion !== 'string' || !(ACCIONES_PC as readonly string[]).includes(o.accion)) return null
  if (typeof o.atajo !== 'string' || o.atajo.length > ATAJO_MAX) return null
  return { id: o.id, token: o.token, accion: o.accion as AccionPc, atajo: o.atajo }
}

/** La PC valida de nuevo y registra; si Rust falla, el backend recibe `fallo_pc` (sin `atajos`: lo toma como inválido). */
export async function atenderPedidoAtajosPc(p: PedidoAtajosPc, device: string, deps: { invoke: Invoke; post: Post }): Promise<void> {
  let resultado: unknown
  try {
    resultado = await deps.invoke('atajos_pc_cambiar', { accion: p.accion, atajo: p.atajo })
  } catch {
    resultado = { codigo: 'fallo_pc' }
  }
  try {
    await deps.post('/api/atajos-pc/respuesta', { id: p.id, device, token: p.token, resultado })
  } catch (e) {
    console.warn('[atajos-pc] no se pudo mandar la respuesta', e)
  }
}

export async function informarAtajosPc(device: string, deps: { invoke: Invoke; post: Post }): Promise<void> {
  try {
    const atajos = await deps.invoke('atajos_pc_informe')
    await deps.post('/api/atajos-pc/informe', { device, atajos })
  } catch (e) {
    console.warn('[atajos-pc] no se pudo informar', e)
  }
}

/** true si quedó escuchando `atajos-cambiaron`; false si no se pudo (se reintenta en la próxima conexión). */
export async function escucharCambiosAtajosPc(device: string, deps: { listen?: Listen; invoke: Invoke; post: Post }): Promise<boolean> {
  if (typeof deps.listen !== 'function') return false
  try {
    await deps.listen('atajos-cambiaron', () => void informarAtajosPc(device, deps))
    return true
  } catch (e) {
    console.warn('[atajos-pc] no se pudo escuchar atajos-cambiaron', e)
    return false
  }
}
