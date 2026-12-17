// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

if (!window.matchMedia) window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never


const { desdeSiHay, gsap } = await import('./index')

describe('desdeSiHay: nada de «GSAP target not found» con listas vacías', () => {
  it('con una lista vacía no agrega el tween ni avisa', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tl = gsap.timeline({ paused: true })
    desdeSiHay(tl, [], { opacity: 0 })
    desdeSiHay(tl, null, { opacity: 0 })
    expect(tl.getChildren().length).toBe(0)
    expect(aviso).not.toHaveBeenCalled()
    aviso.mockRestore()
  })
  it('con elementos sí lo agrega', () => {
    const el = document.createElement('div')
    const tl = gsap.timeline({ paused: true })
    desdeSiHay(tl, [el], { opacity: 0 })
    expect(tl.getChildren().length).toBe(1)
  })
  it('control: GSAP sí avisa con una lista vacía si no se usa el ayudante', () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    gsap.timeline({ paused: true }).from([], { opacity: 0 })
    expect(aviso).toHaveBeenCalled()
    aviso.mockRestore()
  })
})
