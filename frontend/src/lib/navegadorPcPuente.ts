import { t } from '../i18n'
import { ErrorUsuario } from './errores'
import type { Invoke } from './nudoPuente'
import './notchPuente'

export type OpNavegador = 'estado' | 'ir' | 'leer' | 'captura' | 'clic' | 'escribir' | 'tecla' | 'atras' | 'consola'

export interface OrdenNavegador {
  id: string
  token: string
  op: OpNavegador
  args: Record<string, unknown>
  sesion: string
}

const OPS = new Set<string>(['estado', 'ir', 'leer', 'captura', 'clic', 'escribir', 'tecla', 'atras', 'consola'])
/** Los mismos que `ERRORES_PC` del backend (navegador_pc.py). */
const ERRORES_PC = new Set(['sin_ventana', 'frenado', 'no_local', 'password', 'lectura_vieja', 'sin_foco', 'sin_elemento', 'invalido', 'fallo_pc'])
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/

type Post = (url: string, body: unknown) => Promise<unknown>

export function normalizarOrdenNavegador(raw: unknown): OrdenNavegador | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null
  if (typeof o.token !== 'string' || !ID_RE.test(o.token)) return null
  if (typeof o.op !== 'string' || !OPS.has(o.op)) return null
  const args = o.args && typeof o.args === 'object' && !Array.isArray(o.args) ? (o.args as Record<string, unknown>) : {}
  return { id: o.id, token: o.token, op: o.op as OpNavegador, args, sesion: typeof o.sesion === 'string' ? o.sesion : '' }
}

const codigoPc = (e: unknown) => (typeof e === 'string' && ERRORES_PC.has(e) ? e : 'fallo_pc')

/** La PC devuelve el éxito, o `{error, url?, titulo?}` cuando el error trae la página donde quedó. */
function deLaPc(r: unknown): unknown {
  if (!r || typeof r !== 'object' || !('error' in r)) return r
  return { ...(r as Record<string, unknown>), error: codigoPc((r as Record<string, unknown>).error) }
}

export async function atenderOrdenNavegador(orden: OrdenNavegador, device: string, deps: { invoke: Invoke; post: Post }): Promise<void> {
  let resultado: unknown
  try {
    resultado = deLaPc(await deps.invoke('navegador_op', { op: orden.op, args: orden.args, sesion: orden.sesion }))
  } catch (e) {
    resultado = { error: codigoPc(e) }
  }
  try {
    await deps.post('/api/navegador/respuesta', { id: orden.id, device, token: orden.token, resultado })
  } catch (e) {
    // El backend vence el pedido solo; acá queda el rastro para quien mire la consola.
    console.warn('[navegador] no se pudo mandar la respuesta', orden.op, e)
  }
}

/** true si quedó escuchando `navegador-frenar`; false si no se pudo (se reintenta con la próxima orden). */
export async function escucharFrenarNavegador(device: string, deps: { listen?: (e: string, cb: () => void) => unknown; post: Post }): Promise<boolean> {
  if (typeof deps.listen !== 'function') return false
  try {
    await deps.listen('navegador-frenar', () => {
      void Promise.resolve(deps.post('/api/navegador/frenar', { device })).catch((e) => console.warn('[navegador] no se pudo avisar Frenar', e))
    })
    return true
  } catch (e) {
    console.warn('[navegador] no se pudo escuchar navegador-frenar', e)
    return false
  }
}

export function navegadorPcDisponible(w: Window = window): boolean {
  return typeof w.__TAURI__?.core?.invoke === 'function'
}

export async function abrirNavegadorPc(w: Window = window): Promise<void> {
  const invoke = w.__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') throw new ErrorUsuario(t('compartido.entornos.soloApp'))
  try {
    await invoke('navegador_abrir', { url: null })
  } catch (e) {
    throw new ErrorUsuario(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e))
  }
}
