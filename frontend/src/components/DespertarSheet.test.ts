import { createSSRApp, h, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Despertador } from '../api/despertadoresApi'

const d = (p: Partial<Despertador>): Despertador => ({
  id: 'a'.repeat(32), texto: 'Retomá donde quedaste', estado: 'pendiente', disparo: { tipo: 'en', minutos: 15 }, cuando_texto: '15:30',
  vence: 1700000000, destino: { pane_id: 'w1:p1', nombre: 'Backend' }, origen: 'ando', creado: 1, ...p,
})

const dz = reactive({ open: true, pane: 'w1:p1', nombre: 'Backend', items: [] as Despertador[], busy: false, error: '', loaded: true })
vi.mock('../state/despertadores', () => ({
  dz,
  delaSesion: () => dz.items.filter((x) => x.destino.pane_id === dz.pane),
  cerrarDespertar: vi.fn(),
  programar: vi.fn(),
  cancelarDespertador: vi.fn(),
  cargarDespertadores: vi.fn(),
}))
vi.mock('../state/despertadoresFin', () => ({
  opcionesFin: () => ({ sesiones: [{ id: 'w2:p1', nombre: 'Front' }], mrs: [{ id: '7:12', nombre: '!12 feat: algo' }] }),
}))
vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('../lib/focusTrap', () => ({ useFocusTrap: () => ({ onKeydown: () => {} }) }))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))

const { default: Sheet } = await import('./DespertarSheet.vue')

async function render(): Promise<string> {
  const ctx: { teleports?: Record<string, string> } = {}
  await renderToString(createSSRApp({ render: () => h(Sheet) }), ctx)
  return ctx.teleports?.body ?? ''
}

describe('DespertarSheet', () => {
  it('ofrece los chips como radios, el texto sugerido y el botón Programar', async () => {
    dz.items = []
    const html = await render()
    expect(html).toContain('Despertar a «Backend»')
    for (const l of ['15 min', '30 min', '1 h', '2 h', 'Hora…', 'Cuando termine…']) expect(html).toContain(l)
    expect(html).toMatch(/role="radiogroup"/)
    expect((html.match(/role="radio"/g) ?? []).length).toBe(6)
    expect(html).toContain('Retomá donde quedaste y contame en qué estás')
    expect(html).toContain('Programar')
    expect(html).toContain('No tiene despertadores')
  })

  it('lista los de esa sesión con su estado y Cancelar solo en los vivos', async () => {
    dz.items = [
      d({}),
      d({ id: 'b'.repeat(32), estado: 'entregado', cuando_texto: '10:00', texto: 'Ya pasó' }),
      d({ id: 'c'.repeat(32), destino: { pane_id: 'w9:p9', nombre: 'Otra' }, texto: 'De otra sesión' }),
    ]
    const html = await render()
    dz.items = []
    expect(html).toContain('15:30')
    expect(html).toContain('Pendiente')
    expect(html).toContain('Entregado')
    expect(html).not.toContain('De otra sesión')
    expect((html.match(/>Cancelar</g) ?? []).length).toBe(1)
    expect(html).toMatch(/aria-label="Cancelar el despertador de las 15:30"/)
  })

  it('muestra el error del servidor', async () => {
    dz.error = 'Esa sesión ya no está abierta'
    const html = await render()
    dz.error = ''
    expect(html).toContain('Esa sesión ya no está abierta')
  })
})
