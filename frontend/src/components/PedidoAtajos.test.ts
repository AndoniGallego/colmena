// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { PedidoPermiso, PedidoPestana } from '../api/types'
import srcPestana from './PedidoPestanaCard.vue?raw'
import srcPermiso from './PedidoCard.vue?raw'

const fino = vi.hoisted(() => ({ v: true }))
vi.hoisted(() => {
  window.matchMedia = ((q: string) => ({ matches: /pointer: fine/.test(q) && fino.v, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

const { default: PedidoPestanaCard } = await import('./PedidoPestanaCard.vue')
const { default: PedidoCard } = await import('./PedidoCard.vue')

const pestana: PedidoPestana = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  carpeta: '/home/usuario/proyecto',
  mensaje: 'Arrancá',
  origen: { pane_id: 'w1:p1', nombre: 'Tienda', session_id: '' },
  ts: 1_800_000_000,
  vence: 4_000_000_000,
}
const permiso: PedidoPermiso = { id: 'p1', session_id: 's1', pane_id: 'w1:p1', herramienta: 'Read', entrada: { file_path: '/a' }, estado: 'abierto', regla: null }

const ctrlEnter = { key: 'Enter', ctrlKey: true }

describe('atajos en la tarjeta de pedido de pestaña (solo PC)', () => {
  it('Ctrl+Enter abre; Esc nunca rechaza (queda para el chat), con el foco en la tarjeta', async () => {
    const w = mount(PedidoPestanaCard, { props: { pedido: pestana } })
    await w.find('article').trigger('keydown', ctrlEnter)
    await w.find('article').trigger('keydown', { key: 'Escape' })
    expect(w.emitted('abrir')).toEqual([[pestana.id]])
    expect(w.emitted('rechazar')).toBeUndefined()
  })

  it('Ctrl+Enter con el foco en «No» no abre', async () => {
    const w = mount(PedidoPestanaCard, { props: { pedido: pestana } })
    await w.find('button.ghost').trigger('keydown', ctrlEnter)
    expect(w.emitted('abrir')).toBeUndefined()
    await w.find('button.primary').trigger('keydown', ctrlEnter)
    expect(w.emitted('abrir')).toEqual([[pestana.id]])
  })

  it('la tarjeta se puede enfocar al tocarla y los botones dicen su atajo', () => {
    const w = mount(PedidoPestanaCard, { props: { pedido: pestana } })
    expect(w.find('article').attributes('tabindex')).toBe('-1')
    expect(w.find('button.primary').attributes('aria-keyshortcuts')).toContain('Control+Enter')
    expect(w.find('button.ghost').attributes('aria-keyshortcuts')).toBeUndefined()
    expect(w.find('button.ghost kbd').exists()).toBe(false)
    expect(w.findAll('kbd').length).toBe(1)
  })

  it('sin atajo para aceptar en el repo de Colmena ni en un cierre', async () => {
    for (const pedido of [
      { ...pestana, colmena: true },
      { ...pestana, accion: 'cerrar', cierre: { objetivo: 'sesion', target_id: 'w1:t1', label: 'x', sesiones: 1, terminales: 0 } },
    ] as PedidoPestana[]) {
      const w = mount(PedidoPestanaCard, { props: { pedido } })
      await w.find('article').trigger('keydown', ctrlEnter)
      expect(w.emitted('abrir')).toBeUndefined()
      expect(w.find('button.primary').attributes('aria-keyshortcuts')).toBeUndefined()
    }
  })

  it('mientras envía no hace nada', async () => {
    const w = mount(PedidoPestanaCard, { props: { pedido: pestana, busy: true } })
    await w.find('article').trigger('keydown', ctrlEnter)
    expect(w.emitted('abrir')).toBeUndefined()
    expect(w.emitted('rechazar')).toBeUndefined()
  })

  it('en táctil no hay atajos ni pistas', async () => {
    fino.v = false
    try {
      const w = mount(PedidoPestanaCard, { props: { pedido: pestana } })
      await w.find('article').trigger('keydown', ctrlEnter)
      expect(w.emitted('abrir')).toBeUndefined()
      expect(w.findAll('kbd')).toHaveLength(0)
    } finally {
      fino.v = true
    }
  })

  it('las pistas <kbd> solo se ven con puntero fino', () => {
    expect(srcPestana).toMatch(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[^}]*\.kbd/)
  })

  it('la pista solo aparece con la tarjeta enfocada, que es cuando el atajo anda', () => {
    expect(srcPestana).toMatch(/\.ppc:focus-within \.kbd\s*\{\s*display: inline-block/)
    expect(srcPermiso).toMatch(/\.pc:focus-within \.kbd\s*\{\s*display: inline-block/)
  })
})

describe('atajos en la tarjeta de permiso', () => {
  it('Ctrl+Enter permite; Esc nunca rechaza', async () => {
    const w = mount(PedidoCard, { props: { pedido: permiso } })
    await w.find('.pc').trigger('keydown', { key: 'Escape' })
    expect(w.emitted('rechazar')).toBeUndefined()
    await w.find('.pc').trigger('keydown', ctrlEnter)
    expect(w.emitted('permitir')).toEqual([['p1']])
    expect(w.find('button.ghost kbd').exists()).toBe(false)
  })

  it('con el foco en «Rechazar» Ctrl+Enter no permite', async () => {
    const w = mount(PedidoCard, { props: { pedido: permiso } })
    await w.find('button.ghost').trigger('keydown', ctrlEnter)
    expect(w.emitted('permitir')).toBeUndefined()
  })

  it('Bash y lo que la política marcó no tienen atajo ni pista', async () => {
    for (const p of [{ ...permiso, herramienta: 'Bash' }, { ...permiso, categoria: 'gris' as const }]) {
      const w = mount(PedidoCard, { props: { pedido: p } })
      await w.find('.pc').trigger('keydown', ctrlEnter)
      expect(w.emitted('permitir')).toBeUndefined()
      expect(w.find('button.primary').attributes('aria-keyshortcuts')).toBeUndefined()
      expect(w.find('button.primary kbd').exists()).toBe(false)
    }
  })

  it('escribiendo el motivo, Ctrl+Enter y Esc son del textarea', async () => {
    const w = mount(PedidoCard, { props: { pedido: permiso } })
    await w.find('textarea').trigger('keydown', ctrlEnter)
    await w.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(w.emitted('permitir')).toBeUndefined()
    expect(w.emitted('rechazar')).toBeUndefined()
  })

  it('las pistas <kbd> solo se ven con puntero fino', () => {
    expect(srcPermiso).toMatch(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[^}]*\.kbd/)
  })
})
