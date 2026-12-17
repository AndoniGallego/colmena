import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('../lib/focusTrap', () => ({ useFocusTrap: () => ({ onKeydown: () => {} }) }))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))

const { rz } = await import('../state/reglaError')
const { default: Sheet } = await import('./ReglaErrorSheet.vue')

async function render(): Promise<string> {
  const ctx: { teleports?: Record<string, string> } = {}
  await renderToString(createSSRApp({ render: () => h(Sheet) }), ctx)
  return ctx.teleports?.body ?? ''
}

describe('ReglaErrorSheet', () => {
  it('muestra el borrador editable con aprobar y descartar, y el repo solo si hay', async () => {
    Object.assign(rz, { open: true, cargando: false, error: '', guardado: '' })
    rz.propuesta = { id: 'a'.repeat(32), tipo: 'regla', titulo: 'No borrar', texto: '<b>x</b>', patron: '', mensaje: '', destino: 'kit', tiene_repo: false }
    rz.edicion = { destino: 'kit', titulo: 'No borrar', texto: '<b>x</b>', patron: '', mensaje: '' }
    const html = await render()
    expect(html).toContain('Aprobar y guardar')
    expect(html).toContain('Descartar')
    expect(html).toContain('1 de 3 líneas')
    expect(html).not.toContain('<b>x</b>')
    expect(html).toMatch(/value="repo"[^>]*disabled/)
    expect(html).toContain('no se escribe nada hasta que la apruebes')
  })

  it('el gancho pide patrón y no ofrece repo', async () => {
    rz.propuesta = { id: 'a'.repeat(32), tipo: 'gancho', titulo: 'Sin rm', texto: '', patron: 'rm -rf', mensaje: 'no', destino: 'kit', tiene_repo: true }
    rz.edicion = { destino: 'kit', titulo: 'Sin rm', texto: '', patron: 'rm -rf', mensaje: 'no' }
    const html = await render()
    expect(html).toContain('Frenar comandos que coincidan con')
    expect(html).not.toContain('value="repo"')
    rz.open = false
  })
})
