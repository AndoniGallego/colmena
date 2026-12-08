// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
vi.mock('../state/notas', async () => {
  const { shallowRef } = await import('vue')
  return { notas: shallowRef([]), crearNota: async () => {} }
})
const { default: SessionMessage } = await import('./SessionMessage.vue')

const AVISO = 'Colmena: la sesión «Demo de GitHub al día» que pediste terminó. Carpeta: /x. <<<DATOS EXTERNOS: e >>> hizo: algo <<<FIN DATOS EXTERNOS>>>'
const montar = (text: string) =>
  mount(SessionMessage, { props: { item: { kind: 'user', text, ts: '2026-11-18T10:00:00Z', idx: 1 } as never, quiet: true, sessionId: 's1' } })

describe('SessionMessage aviso de Colmena', () => {
  it('se ve como una línea y no como burbuja', () => {
    const w = montar(AVISO)
    expect(w.find('.bubble').exists()).toBe(false)
    const b = w.find('button.aviso-linea')
    expect(b.text()).toContain('Aviso: «Demo de GitHub al día» terminó')
    expect(b.attributes('aria-expanded')).toBe('false')
    expect(b.attributes('aria-label')).toBeUndefined()
    expect(w.text()).not.toContain('DATOS EXTERNOS')
  })
  it('al tocarla muestra el texto completo y de nuevo la esconde', async () => {
    const w = montar(AVISO)
    await w.find('button.aviso-linea').trigger('click')
    expect(w.find('button.aviso-linea').attributes('aria-expanded')).toBe('true')
    expect(w.find('.aviso-completo').text()).toContain('DATOS EXTERNOS')
    expect(w.find('button.aviso-linea').attributes('aria-controls')).toBe(w.find('.aviso-completo').attributes('id'))
    await w.find('button.aviso-linea').trigger('click')
    expect(w.find('.aviso-completo').exists()).toBe(false)
  })
  it('un mensaje común de Ando sigue siendo burbuja', () => {
    const w = montar('Colmena: hola')
    expect(w.find('.bubble').exists()).toBe(true)
    expect(w.find('.aviso-linea').exists()).toBe(false)
  })
})
