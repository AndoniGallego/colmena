import { beforeEach, describe, expect, it, vi } from 'vitest'

const cambiarAutonomia = vi.fn()
const registrarUso = vi.fn()
vi.mock('./app', () => ({ cambiarAutonomia: (...a: unknown[]) => cambiarAutonomia(...a) }))
vi.mock('./usoRegistro', () => ({ registrarUso: (...a: unknown[]) => registrarUso(...a) }))

const { abrirAutonomia, confirmarAutonomia } = await import('./autonomia')

describe('telemetría del cambio de autonomía', () => {
  beforeEach(() => {
    cambiarAutonomia.mockReset()
    registrarUso.mockReset()
  })

  it('al cambiar el nivel cuenta solo el nivel nuevo, sin la sesión', async () => {
    cambiarAutonomia.mockResolvedValue(undefined)
    abrirAutonomia('s1', 'acceptEdits')
    await confirmarAutonomia()
    expect(registrarUso).toHaveBeenCalledWith('autonomia', 'ediciones')
    abrirAutonomia('s1', 'auto')
    await confirmarAutonomia('1234')
    expect(registrarUso).toHaveBeenLastCalledWith('autonomia', 'automatica')
  })

  it('si el cambio falla no cuenta nada', async () => {
    cambiarAutonomia.mockRejectedValue(new Error('x'))
    abrirAutonomia('s1', 'default')
    await confirmarAutonomia()
    expect(registrarUso).not.toHaveBeenCalled()
  })
})
