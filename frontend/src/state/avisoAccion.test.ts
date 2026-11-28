import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'
import { avisarAccion, avisosAccion, borrarConDeshacer, pausarAviso, reanudarAviso, quitarAvisoAccion, reiniciarAvisosAccion } from './avisoAccion'

beforeEach(() => {
  vi.useFakeTimers()
  reiniciarAvisosAccion()
})
afterEach(() => {
  reiniciarAvisosAccion()
  vi.useRealTimers()
})

describe('avisarAccion', () => {
  it('vence a los 5 s por defecto, llama alVencer una vez y lo quita', () => {
    const alVencer = vi.fn()
    avisarAccion({ texto: 'Nota borrada', alVencer })
    vi.advanceTimersByTime(4999)
    expect(alVencer).not.toHaveBeenCalled()
    expect(avisosAccion).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(alVencer).toHaveBeenCalledTimes(1)
    expect(avisosAccion).toHaveLength(0)
    vi.advanceTimersByTime(20000)
    expect(alVencer).toHaveBeenCalledTimes(1)
  })

  it('tocar la acción la ejecuta, quita el aviso y no llama alVencer', () => {
    const alVencer = vi.fn()
    const hacer = vi.fn()
    const id = avisarAccion({ texto: 'x', accion: { label: 'Deshacer', hacer }, alVencer })
    avisosAccion.find((a) => a.id === id)!.tocar()
    expect(hacer).toHaveBeenCalledTimes(1)
    expect(avisosAccion).toHaveLength(0)
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
  })

  it('dos avisos son independientes y el más nuevo queda último', () => {
    const a = vi.fn()
    const b = vi.fn()
    avisarAccion({ texto: 'uno', alVencer: a })
    vi.advanceTimersByTime(2000)
    const idB = avisarAccion({ texto: 'dos', alVencer: b })
    expect(avisosAccion.map((x) => x.texto)).toEqual(['uno', 'dos'])
    vi.advanceTimersByTime(3000)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).not.toHaveBeenCalled()
    expect(avisosAccion.map((x) => x.texto)).toEqual(['dos'])
    avisosAccion.find((x) => x.id === idB)!.tocar()
    vi.advanceTimersByTime(60000)
    expect(b).not.toHaveBeenCalled()
  })

  it('respeta ms y quitarAvisoAccion cancela sin llamar alVencer', () => {
    const alVencer = vi.fn()
    const id = avisarAccion({ texto: 'x', ms: 10000, alVencer })
    vi.advanceTimersByTime(9999)
    expect(avisosAccion).toHaveLength(1)
    quitarAvisoAccion(id)
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    expect(avisosAccion).toHaveLength(0)
  })
})

describe('borrarConDeshacer', () => {
  const montar = (borrar: () => Promise<void> = async () => {}) => {
    const o = { ocultar: vi.fn(), mostrar: vi.fn(), borrar: vi.fn(borrar) }
    borrarConDeshacer({ texto: 'Nota borrada', ...o })
    return o
  }

  it('oculta al instante y no borra antes de 5 s', () => {
    const o = montar()
    expect(o.ocultar).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(4999)
    expect(o.borrar).not.toHaveBeenCalled()
    expect(avisosAccion[0].accion?.label).toBe('Deshacer')
  })

  it('Deshacer vuelve a mostrar y nunca borra', () => {
    const o = montar()
    avisosAccion[0].tocar()
    expect(o.mostrar).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60000)
    expect(o.borrar).not.toHaveBeenCalled()
  })

  it('al vencer borra una vez y no vuelve a mostrar', async () => {
    const o = montar()
    await vi.advanceTimersByTimeAsync(5000)
    expect(o.borrar).toHaveBeenCalledTimes(1)
    expect(o.mostrar).not.toHaveBeenCalled()
  })

  it('si falla al vencer, vuelve a mostrar y avisa', async () => {
    const o = montar(async () => {
      throw new Error('x')
    })
    await vi.advanceTimersByTimeAsync(5000)
    expect(o.mostrar).toHaveBeenCalledTimes(1)
    expect(avisosAccion.map((a) => a.texto)).toEqual(['No pude borrarlo'])
  })

  it('dos borrados seguidos mantienen cada Deshacer', async () => {
    const a = montar()
    const b = montar()
    expect(avisosAccion).toHaveLength(2)
    avisosAccion[0].tocar()
    expect(a.mostrar).toHaveBeenCalledTimes(1)
    expect(b.mostrar).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)
    expect(b.borrar).toHaveBeenCalledTimes(1)
    expect(a.borrar).not.toHaveBeenCalled()
  })
})

describe('pausa del aviso', () => {
  it('pausar detiene el reloj y reanudar sigue con lo que quedaba', () => {
    const alVencer = vi.fn()
    const id = avisarAccion({ texto: 'x', alVencer })
    vi.advanceTimersByTime(3000)
    pausarAviso(id, 'puntero')
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    reanudarAviso(id, 'puntero')
    vi.advanceTimersByTime(1999)
    expect(alVencer).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(alVencer).toHaveBeenCalledTimes(1)
  })

  it('con puntero y foco a la vez, sigue pausado hasta soltar los dos', () => {
    const alVencer = vi.fn()
    const id = avisarAccion({ texto: 'x', alVencer })
    pausarAviso(id, 'puntero')
    pausarAviso(id, 'foco')
    reanudarAviso(id, 'puntero')
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    reanudarAviso(id, 'foco')
    vi.advanceTimersByTime(5000)
    expect(alVencer).toHaveBeenCalledTimes(1)
  })
})

describe('cancelar todo (logout)', () => {
  it('reiniciar llama alCancelar de cada pendiente y nunca alVencer', () => {
    const alVencer = vi.fn()
    const alCancelar = vi.fn()
    avisarAccion({ texto: 'x', alVencer, alCancelar })
    reiniciarAvisosAccion()
    expect(alCancelar).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
  })

  it('un borrado pendiente se vuelve a mostrar y no se borra', () => {
    const o = { ocultar: vi.fn(), mostrar: vi.fn(), borrar: vi.fn(async () => {}) }
    borrarConDeshacer({ texto: 'x', ...o })
    reiniciarAvisosAccion()
    vi.advanceTimersByTime(60000)
    expect(o.mostrar).toHaveBeenCalledTimes(1)
    expect(o.borrar).not.toHaveBeenCalled()
  })
})

describe('errores al borrar', () => {
  it('un 401 no vuelve a mostrar ni avisa', async () => {
    const o = {
      ocultar: vi.fn(),
      mostrar: vi.fn(),
      borrar: vi.fn(async () => {
        throw new ApiError(401, 'no')
      }),
    }
    borrarConDeshacer({ texto: 'x', ...o })
    await vi.advanceTimersByTimeAsync(5000)
    expect(o.mostrar).not.toHaveBeenCalled()
    expect(avisosAccion).toHaveLength(0)
  })

  it('alFallar reemplaza a mostrar y igual avisa', async () => {
    const o = {
      ocultar: vi.fn(),
      mostrar: vi.fn(),
      alFallar: vi.fn(),
      borrar: vi.fn(async () => {
        throw new Error('x')
      }),
    }
    borrarConDeshacer({ texto: 'x', ...o })
    await vi.advanceTimersByTimeAsync(5000)
    expect(o.alFallar).toHaveBeenCalledTimes(1)
    expect(o.mostrar).not.toHaveBeenCalled()
    expect(avisosAccion.map((a) => a.texto)).toEqual(['No pude borrarlo'])
  })
})
