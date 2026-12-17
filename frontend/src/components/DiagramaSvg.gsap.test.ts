// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const { toDiagrama } = await import('../lib/diagrama')
const { escenaDe } = await import('../lib/bloque')
const { default: DiagramaSvg } = await import('./DiagramaSvg.vue')

afterEach(() => vi.restoreAllMocks())

describe('DiagramaSvg: la entrada no pide elementos que no hay', () => {
  it('un diagrama sin grupos ni líneas de vida entra sin «GSAP target not found»', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const d = toDiagrama({ titulo: 'x', nodos: [{ id: 'a', nombre: 'A', tipo: 'app' }, { id: 'b', nombre: 'B', tipo: 'servicio' }], conexiones: [{ de: 'a', a: 'b' }] })!
    const w = mount(DiagramaSvg, { props: { escena: escenaDe(d, 800, 600) } })
    ;(w.vm as unknown as { entrar: (soft: boolean) => unknown }).entrar(false)
    await nextTick()
    await new Promise((r) => setTimeout(r, 30))
    expect(aviso.mock.calls.filter((c) => String(c[0]).includes('not found'))).toEqual([])
    w.unmount()
  })
})
