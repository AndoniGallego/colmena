import { beforeEach, describe, expect, it, vi } from 'vitest'

let suave = false
const to = vi.fn((_el: unknown, v: { onComplete?: () => void }) => v.onComplete?.())
const fromTo = vi.fn()

vi.mock('../motion', () => ({
  gsap: { to: (...a: [unknown, { onComplete?: () => void }]) => to(...a), fromTo: (...a: unknown[]) => fromTo(...a), killTweensOf: vi.fn() },
  isSoft: () => suave,
}))
vi.mock('../state/saltoApertura', () => ({}))

const { crearVueloDeSalto, entrarPorSalto, ENTRADA_SALTO_S, SALIDA_SALTO_S } = await import('./saltoVuelo')

describe('vuelo del salto entre chats', () => {
  const el = {} as HTMLElement
  beforeEach(() => {
    suave = false
    to.mockClear()
    fromTo.mockClear()
  })

  it('sale cerrándose hacia el centro, corto, y avisa al terminar', async () => {
    const p = crearVueloDeSalto(() => el, () => true).salir(1)
    expect(p).toBeInstanceOf(Promise)
    await p
    const v = to.mock.calls[0][1] as Record<string, unknown>
    expect(v).toMatchObject({ opacity: 0, ease: 'power2.in', duration: SALIDA_SALTO_S })
    expect(SALIDA_SALTO_S).toBeLessThanOrEqual(0.18)
    expect(v.y as number).toBeLessThan(0)
  })

  it('entra con la curva del vuelo de la Reunión desde el lado del salto', () => {
    entrarPorSalto(el, -1)
    const [, desde, hasta] = fromTo.mock.calls[0] as [unknown, Record<string, number>, Record<string, unknown>]
    expect(desde.y).toBeLessThan(0)
    expect(hasta).toMatchObject({ opacity: 1, ease: 'power2.out', duration: ENTRADA_SALTO_S })
    expect(ENTRADA_SALTO_S).toBeLessThanOrEqual(0.25)
  })

  it('sin chat a la vista (celu) no anima la salida', () => {
    expect(crearVueloDeSalto(() => el, () => false).salir(1)).toBeUndefined()
    expect(crearVueloDeSalto(() => null, () => true).salir(1)).toBeUndefined()
    expect(to).not.toHaveBeenCalled()
  })

  it('con movimiento reducido: sin salida y la entrada es solo un fundido corto', () => {
    suave = true
    expect(crearVueloDeSalto(() => el, () => true).salir(1)).toBeUndefined()
    expect(to).not.toHaveBeenCalled()
    entrarPorSalto(el, 1)
    const [, desde, hasta] = fromTo.mock.calls[0] as [unknown, Record<string, unknown>, Record<string, unknown>]
    expect(desde).toEqual({ opacity: 0 })
    expect(hasta).not.toHaveProperty('y')
    expect(hasta).not.toHaveProperty('scale')
    expect(hasta.duration as number).toBeLessThanOrEqual(0.15)
  })
})
