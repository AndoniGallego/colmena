// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const { toDiagrama } = await import('../lib/diagrama')
const { escenaDe } = await import('../lib/bloque')
const { default: DiagramaSvg } = await import('./DiagramaSvg.vue')

function escena(nodos: unknown[]) {
  const d = toDiagrama({ titulo: 'x', nodos, conexiones: [] })!
  return escenaDe(d, 800, 600)
}

describe('DiagramaSvg: iconos por tipo', () => {
  it('un nodo con emoji dibuja el ícono de su tipo y no el emoji', () => {
    const w = mount(DiagramaSvg, { props: { escena: escena([{ id: 'a', nombre: 'Robot', tipo: 'servicio', icono: '🤖' }]), estatico: true } })
    expect(w.find('[data-icono="servicio"]').exists()).toBe(true)
    expect(w.html()).not.toContain('🤖')
  })

  it('cada tipo con dibujo tiene su ícono; caja y decisión no llevan', () => {
    const tipos = ['persona', 'app', 'servicio', 'datos', 'externo', 'nota']
    const nodos = [...tipos, 'caja', 'decision'].map((t, i) => ({ id: `n${i}`, nombre: t, tipo: t }))
    const w = mount(DiagramaSvg, { props: { escena: escena(nodos), estatico: true } })
    const dibujados = w.findAll('[data-icono]').map((e) => e.attributes('data-icono'))
    expect(dibujados.sort()).toEqual([...tipos].sort())
  })
})
