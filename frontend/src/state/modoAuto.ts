import { t as tr } from '../i18n'
import { reactive } from 'vue'
import { ApiError } from '../api/types'
import { pasarAModoAuto } from './app'

export const modoAutoPin = reactive({
  open: false,
  busy: false,
  error: null as string | null,
  lockedUntil: null as number | null,
  sid: null as string | null,
})

export function abrirModoAuto(sid: string) {
  modoAutoPin.sid = sid
  modoAutoPin.error = null
  modoAutoPin.lockedUntil = null
  modoAutoPin.open = true
}

export async function confirmarModoAuto(pin: string): Promise<void> {
  const sid = modoAutoPin.sid
  if (!sid || modoAutoPin.busy) return
  modoAutoPin.busy = true
  modoAutoPin.error = null
  try {
    await pasarAModoAuto(sid, pin)
    modoAutoPin.open = false
    modoAutoPin.sid = null
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      modoAutoPin.lockedUntil = Date.now() + (e.retryAfter ?? 600) * 1000
      modoAutoPin.error = tr('compartido.pin.demasiados')
    } else if (e instanceof ApiError && e.status === 403) {
      modoAutoPin.error = tr('compartido.pin.incorrecto')
    } else {
      modoAutoPin.error = e instanceof ApiError ? e.detail : tr('compartido.modoAuto.error')
    }
  } finally {
    modoAutoPin.busy = false
  }
}

export function cerrarModoAuto() {
  modoAutoPin.open = false
  modoAutoPin.sid = null
}
