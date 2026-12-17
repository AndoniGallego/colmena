import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../motion', async () => {
  const { ref } = await import('vue')
  return {
    gsap: {
      set() {},
      to() {},
      fromTo() {},
      from() {},
      timeline: () => ({ to() { return this }, fromTo() { return this }, from() { return this }, kill() {} }),
      delayedCall() {},
      utils: { random: () => 1 },
    },
    isSoft: () => true,
    soft: ref(true),
    brandHop: ref(0),
    useGsap: () => ({ run: (fn: () => void) => fn() }),
  }
})

// El logo de Colmena es el panal de antes del 15/12: una celda al centro y seis alrededor, en una sola versión.
describe('LogoPanal', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  const render = async (props: Record<string, unknown>, comp = './LogoPanal.vue') => {
    const { default: C } = await import(/* @vite-ignore */ comp)
    return renderToString(createSSRApp({ render: () => h(C, props) }))
  }

  it('es un panal: el centro y seis celdas, cada una con su fondo y su luz', async () => {
    const html = await render({ size: 28 })
    expect(html.match(/class="core"/g)).toHaveLength(1)
    expect(html.match(/class="dim"/g)).toHaveLength(6)
    expect(html.match(/class="lit"/g)).toHaveLength(6)
    expect(html).toContain('width="28"')
  })

  it('el modo sale de las props: reposo, trabajando, te toca y cargador', async () => {
    expect(await render({})).toContain('data-mode="idle"')
    expect(await render({ active: 2 })).toContain('data-mode="working"')
    expect(await render({ active: 2, attention: true })).toContain('data-mode="attention"')
    expect(await render({ loader: true })).toContain('data-mode="loader"')
  })

  it('sin conexión se apaga', async () => {
    expect(await render({ live: false })).toMatch(/class="mark off"/)
  })

  it('BrandMark es el panal, sin variantes', async () => {
    const html = await render({ size: 40, active: 1 }, '../BrandMark.vue')
    expect(html).toContain('brand-mark')
    expect(html.match(/class="dim"/g)).toHaveLength(6)
    expect(html).not.toContain('<canvas')
  })
})
