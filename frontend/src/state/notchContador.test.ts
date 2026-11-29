import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { SesionNotch } from '../lib/notchCeldas'

vi.hoisted(() => {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    screen: { availWidth: 800, availHeight: 600 },
  })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({
  isSoft: () => true,
  gsap: { set() {}, to() {}, fromTo() {}, killTweensOf() {} },
}))

const fuente = vi.hoisted(() => ({ lista: null as null | { value: unknown[] } }))
vi.mock('../lib/notchCeldas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/notchCeldas')>()
  const { ref } = await import('vue')
  fuente.lista = ref([])
  return { ...real, sesionesNotch: () => fuente.lista!.value }
})

const { iniciarContadorBandeja, setPuente } = await import('./notchEstado')

const ses = (estado: SesionNotch['estado'], i: number) => ({ id: 's' + i, estado }) as unknown as SesionNotch
const poner = (...e: SesionNotch['estado'][]) => {
  fuente.lista!.value = e.map(ses)
}

describe('iniciarContadorBandeja', () => {
  it('manda la cantidad que espera solo cuando cambia', async () => {
    const bandejaContador = vi.fn()
    setPuente({ bandejaContador } as never)
    poner('trabajando')
    const detener = iniciarContadorBandeja()
    expect(bandejaContador.mock.calls).toEqual([[0]])
    poner('te-toca', 'te-toca')
    await nextTick()
    poner('te-toca', 'te-toca', 'trabajando')
    await nextTick()
    poner('te-toca', 'termino')
    await nextTick()
    expect(bandejaContador.mock.calls).toEqual([[0], [2], [1]])
    detener()
    poner()
    await nextTick()
    expect(bandejaContador).toHaveBeenCalledTimes(3)
  })

  it('con un puente de app vieja (sin el método) no falla', () => {
    setPuente({} as never)
    expect(() => iniciarContadorBandeja()()).not.toThrow()
  })
})
