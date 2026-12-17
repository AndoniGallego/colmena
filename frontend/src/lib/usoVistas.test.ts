import { describe, expect, it, vi } from 'vitest'
import { crearUsoVistas } from './usoVistas'

function armar() {
  let t = 1000
  let tick: (() => void) | null = null
  const enviar = vi.fn().mockResolvedValue(undefined)
  const uso = crearUsoVistas({
    enviar,
    ahora: () => t,
    programar: (fn) => {
      tick = fn
      return 1
    },
    cancelar: () => (tick = null),
  })
  return { uso, enviar, avanzar: (ms: number) => (t += ms), disparar: () => tick?.() }
}

describe('usoVistas', () => {
  it('agrega por vista y detalle y manda un solo lote al vencer el plazo', () => {
    const { uso, enviar, avanzar, disparar } = armar()
    uso.registrar('tareas')
    avanzar(10_000)
    uso.registrar('tareas')
    uso.registrar('ajustes', 'ias')
    expect(enviar).not.toHaveBeenCalled()
    disparar()
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(enviar).toHaveBeenCalledWith([
      { nombre: 'tareas', n: 2 },
      { nombre: 'ajustes', detalle: 'ias', n: 1 },
    ])
  })

  it('ignora repeticiones de la misma vista dentro de 3 segundos', () => {
    const { uso, enviar, avanzar } = armar()
    uso.registrar('kit')
    avanzar(1000)
    uso.registrar('kit')
    avanzar(3000)
    uso.registrar('kit')
    uso.vaciar()
    expect(enviar).toHaveBeenCalledWith([{ nombre: 'kit', n: 2 }])
  })

  it('vaciar sin nada pendiente no manda y vuelve a empezar de cero', () => {
    const { uso, enviar } = armar()
    uso.vaciar()
    uso.registrar('mrs')
    uso.vaciar()
    uso.vaciar()
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('un envío que falla no rompe ni reintenta', async () => {
    const enviar = vi.fn().mockRejectedValue(new Error('x'))
    const uso = crearUsoVistas({ enviar, ahora: () => 0, programar: () => 1, cancelar: () => undefined })
    uso.registrar('board')
    expect(() => uso.vaciar()).not.toThrow()
    await Promise.resolve()
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('varias vistas distintas van en una sola llamada', () => {
    const { uso, enviar } = armar()
    const dets = ['apariencia', 'ias', 'memoria', 'permisos', 'avisos', 'atajos', 'rendimiento', 'mantenimiento', 'sesion'] as const
    for (const d of dets) uso.registrar('ajustes', d)
    uso.vaciar()
    expect(enviar.mock.calls[0][0]).toHaveLength(9)
  })
})
