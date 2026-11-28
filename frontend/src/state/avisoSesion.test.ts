import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

const auth = ref('ready')
vi.mock('./app', () => ({ auth }))

const { avisarAccion, avisosAccion, reiniciarAvisosAccion } = await import('./avisoAccion')
const { cancelarAvisosAlPerderSesion } = await import('./avisoSesion')

beforeEach(() => {
  vi.useFakeTimers()
  auth.value = 'ready'
  reiniciarAvisosAccion()
})
afterEach(() => {
  reiniciarAvisosAccion()
  vi.useRealTimers()
})

describe('cancelarAvisosAlPerderSesion', () => {
  it('al volver al login cancela los pendientes sin ejecutarlos', async () => {
    const stop = cancelarAvisosAlPerderSesion()
    const alVencer = vi.fn()
    const alCancelar = vi.fn()
    avisarAccion({ texto: 'x', alVencer, alCancelar })
    auth.value = 'login'
    await nextTick()
    expect(avisosAccion).toHaveLength(0)
    expect(alCancelar).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    stop()
  })

  it('un corte de red (offline) no cancela nada', async () => {
    const stop = cancelarAvisosAlPerderSesion()
    avisarAccion({ texto: 'x' })
    auth.value = 'offline'
    await nextTick()
    expect(avisosAccion).toHaveLength(1)
    stop()
  })
})
