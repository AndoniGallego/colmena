import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Problema } from '../api/problemasApi'

vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('../lib/focusTrap', () => ({ useFocusTrap: () => ({ onKeydown: () => {} }) }))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))

const { pz } = await import('../state/problemas')
const { default: Sheet } = await import('./ProblemasSheet.vue')

const p = (x: Partial<Problema>): Problema => ({
  id: 'a'.repeat(32), sesion_id: 'w1:p1', nombre: 'Back', tipo: 'credencial', detalle: 'x', ts: 1, ultimo: 1, repeticiones: 1, visto: false, ...x,
})

async function render(items: Problema[], pane = ''): Promise<string> {
  pz.items = items
  pz.pane = pane
  pz.open = true
  const ctx: { teleports?: Record<string, string> } = {}
  await renderToString(createSSRApp({ render: () => h(Sheet) }), ctx)
  pz.open = false
  return ctx.teleports?.body ?? ''
}

describe('ProblemasSheet', () => {
  it('muestra el detalle escapado: nunca HTML ni markdown ejecutable', async () => {
    const html = await render([p({ detalle: '<img src=x onerror=alert(1)> **negrita**' })])
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; **negrita**')
  })

  it('muestra tipo, sesión, repeticiones y las acciones', async () => {
    const html = await render([p({ repeticiones: 4 }), p({ id: 'b'.repeat(32), visto: true, tipo: 'entorno' })])
    expect(html).toContain('Credencial')
    expect(html).toContain('Entorno')
    expect(html).toContain('Back')
    expect(html).toContain('se repitió 4 veces')
    expect((html.match(/>Marcar visto</g) ?? []).length).toBe(1)
    expect(html).toContain('Borrar los vistos')
  })

  it('filtra por sesión y avisa cuando no hay nada', async () => {
    const html = await render([p({}), p({ id: 'b'.repeat(32), sesion_id: 'w2:p1', nombre: 'Otra', tipo: 'entorno' })], 'w2:p1')
    expect(html).toContain('Problemas de Otra')
    expect(html).not.toContain('Credencial')
    expect(html).toContain('Entorno')
    expect(await render([])).toContain('Ninguna sesión reportó problemas.')
  })
})
