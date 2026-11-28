// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never
let ver: ((es: { isIntersecting: boolean }[]) => void) | null = null
globalThis.IntersectionObserver = class {
  constructor(cb: (es: { isIntersecting: boolean }[]) => void) {
    ver = cb
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
} as never

const { toDiagrama } = await import('../lib/diagrama')
const { default: DiagramaCard } = await import('./DiagramaCard.vue')

const proceso = (n: number) =>
  toDiagrama({ tipo: 'proceso', titulo: 'Despliegue', pasos: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, texto: `Paso número ${i + 1} del despliegue` })) })!

describe('DiagramaCard: procesos largos y carga', () => {
  it('un proceso muy largo se corta en el chat y ofrece verlo entero', async () => {
    const w = mount(DiagramaCard, { props: { diagrama: proceso(20) }, attachTo: document.body })
    await flushPromises()
    expect(w.find('.lienzo').classes()).toContain('cortado')
    expect(w.find('[data-ver-entero]').exists()).toBe(true)
    w.unmount()
  })

  it('uno corto no se corta', async () => {
    const w = mount(DiagramaCard, { props: { diagrama: proceso(2) }, attachTo: document.body })
    await flushPromises()
    expect(w.find('.lienzo').classes()).not.toContain('cortado')
    expect(w.find('[data-ver-entero]').exists()).toBe(false)
    w.unmount()
  })

  it('muestra un esqueleto hasta que el dibujo entra', async () => {
    const w = mount(DiagramaCard, { props: { diagrama: proceso(3) }, attachTo: document.body })
    await flushPromises()
    expect(w.find('[data-esqueleto]').exists()).toBe(true)
    ver?.([{ isIntersecting: true }])
    await flushPromises()
    expect(w.find('[data-esqueleto]').exists()).toBe(false)
    w.unmount()
  })
})
