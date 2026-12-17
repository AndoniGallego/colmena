import { t as tr } from '../i18n'
import { reactive } from 'vue'
import { ApiError } from '../api/types'
import type { Nivel } from '../lib/modoPermisos'
import { cambiarAutonomia } from './app'
import { registrarUso } from './usoRegistro'

/** Telemetría: solo el nivel nuevo, nunca la sesión. */
const DETALLE_NIVEL = { default: 'supervisada', acceptEdits: 'ediciones', auto: 'automatica' } as const

export const autonomiaSheet = reactive({
  paso: null as 'pin' | 'confirmar' | null,
  busy: false,
  error: null as string | null,
  lockedUntil: null as number | null,
  sid: null as string | null,
  nivel: null as Nivel | null,
})

export function abrirAutonomia(sid: string, nivel: Nivel) {
  autonomiaSheet.sid = sid
  autonomiaSheet.nivel = nivel
  autonomiaSheet.error = null
  autonomiaSheet.lockedUntil = null
  autonomiaSheet.paso = nivel === 'auto' ? 'pin' : 'confirmar'
}

export async function confirmarAutonomia(pin?: string): Promise<void> {
  const { sid, nivel } = autonomiaSheet
  if (!sid || !nivel || autonomiaSheet.busy) return
  autonomiaSheet.busy = true
  autonomiaSheet.error = null
  try {
    await cambiarAutonomia(sid, nivel, nivel === 'auto' ? pin : undefined)
    registrarUso('autonomia', DETALLE_NIVEL[nivel])
    cerrarAutonomia()
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      autonomiaSheet.lockedUntil = Date.now() + (e.retryAfter ?? 600) * 1000
      autonomiaSheet.error = tr('compartido.pin.demasiados')
    } else if (e instanceof ApiError && e.status === 403) {
      autonomiaSheet.error = tr('compartido.pin.incorrecto')
    } else {
      autonomiaSheet.error = e instanceof ApiError ? e.detail : tr('compartido.autonomia.error')
    }
  } finally {
    autonomiaSheet.busy = false
  }
}

export function cerrarAutonomia() {
  autonomiaSheet.paso = null
  autonomiaSheet.sid = null
  autonomiaSheet.nivel = null
}
