import { reactive } from 'vue'
import type { Board } from '../api/types'
import { RETOMANDO_MS } from '../lib/retomando'

/** Cuándo siguió cada sesión tras un permiso o una respuesta dada desde acá (ms); el reloj de «Trabajando» cuenta desde ahí. */
export const retomadoEn = reactive<Record<string, number>>({})

/** Sesiones recién aprobadas o contestadas que el tablero todavía muestra esperando. */
const pendientes = reactive<Record<string, true>>({})
const relojes = new Map<string, ReturnType<typeof setTimeout>>()
/** Lo que hace el tablero cuando el usuario actúa (congelar el orden); se anota desde state/saltos para no atar este módulo al tablero. */
const alRetomarFns: (() => void)[] = []

export function alRetomar(fn: () => void): void {
  alRetomarFns.push(fn)
}

export function soltarRetomado(sid: string): void {
  clearTimeout(relojes.get(sid))
  relojes.delete(sid)
  delete pendientes[sid]
}

/** El usuario aprobó o contestó: estado intermedio y el tablero no se reordena debajo del dedo. */
export function marcarRetomado(sid: string): void {
  retomadoEn[sid] = Date.now()
  pendientes[sid] = true
  clearTimeout(relojes.get(sid))
  relojes.set(
    sid,
    setTimeout(() => soltarRetomado(sid), RETOMANDO_MS),
  )
  for (const fn of alRetomarFns) fn()
}

export function retomando(sid: string | null | undefined): boolean {
  return !!sid && !!pendientes[sid]
}

/** Cuando el tablero muestra que la sesión ya no espera, deja de estar retomando (un permiso nuevo vuelve a decir Bloqueado). */
export function revisarRetomando(board: Board | null): void {
  if (!board || !Object.keys(pendientes).length) return
  for (const ws of board.workspaces) {
    for (const a of [...ws.tabs.flatMap((t) => t.agents), ...(ws.ayudantes ?? [])]) {
      if (a.session_id && pendientes[a.session_id] && a.status !== 'blocked' && !a.asks_user) soltarRetomado(a.session_id)
    }
  }
}
