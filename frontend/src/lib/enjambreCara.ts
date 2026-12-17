import type { AuthState } from '../state/app'

export type CaraNotch = { tipo: 'cargando' } | { tipo: 'enjambre'; live: boolean }

/** Cargando mientras se chequea la sesión; después el enjambre, vivo solo con conexión en vivo y sesión iniciada. */
export function caraDelNotch(auth: AuthState, enVivo: boolean): CaraNotch {
  if (auth === 'checking') return { tipo: 'cargando' }
  return { tipo: 'enjambre', live: auth === 'ready' && enVivo }
}
