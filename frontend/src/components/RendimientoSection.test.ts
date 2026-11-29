// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type Consumo } from '../api/types'

// Función común (no vi.fn): vitest marca como no atendido un vi.fn que rechaza aunque el componente lo atrape.
const respuesta: { leer: () => Promise<Consumo> } = { leer: async () => base }
vi.mock('../state/app', () => ({ getConsumo: () => respuesta.leer() }))

const { default: RendimientoSection } = await import('./RendimientoSection.vue')

const base: Consumo = {
  app: { ts: '2026-11-28T10:00:00-03:00', version: '0.2.0', cpu_pm: 8, ram_mb: 92, webview_mb: 310, procesos: 4 },
  back: { cpu_pm: 3, ram_mb: 118 },
  versiones: [{ version: '0.1.9', muestras: 20, cpu_pm: 9, ram_mb: 88 }, { version: '0.2.0', muestras: 10, cpu_pm: 8, ram_mb: 92 }],
  regresion: null,
}

async function montar(c: Consumo | Error) {
  respuesta.leer = c instanceof Error ? async () => { throw c } : async () => c
  const w = mount(RendimientoSection)
  await flushPromises()
  return w
}

describe('RendimientoSection', () => {

  it('muestra la app, los webviews y el back', async () => {
    const w = await montar(base)
    expect(w.text()).toContain('0,8 % de CPU · 92 MB')
    expect(w.text()).toContain('4 ventanas')
    expect(w.text()).toContain('310 MB')
    expect(w.text()).toContain('0,3 % de CPU · 118 MB')
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })

  it('lista la mediana por versión', async () => {
    const w = await montar(base)
    expect(w.text()).toContain('0.1.9')
    expect(w.text()).toContain('88 MB')
  })

  it('sin datos de la app dice que todavía no hay', async () => {
    const w = await montar({ ...base, app: null, versiones: [] })
    expect(w.text()).toContain('Sin datos todavía')
    expect(w.text()).toContain('Todavía no hay versiones medidas')
  })

  it('avisa cuando una versión gasta 1,5 veces más', async () => {
    const w = await montar({ ...base, regresion: { version: '0.2.0', anterior: '0.1.9', metrica: 'ram_mb', antes: 88, ahora: 150 } })
    const a = w.find('[role="alert"]')
    expect(a.text()).toBe('La versión 0.2.0 usa más memoria que la 0.1.9: 150 MB contra 88 MB.')
  })

  it('con un back viejo (404) dice que todavía no hay datos, no que falló', async () => {
    const w = await montar(new ApiError(404, 'No encontrado'))
    expect(w.text()).toContain('Sin datos todavía')
    expect(w.text()).not.toContain('No pude leer el consumo')
  })

  it('si falla la lectura lo dice', async () => {
    const w = await montar(new Error('x'))
    expect(w.text()).toContain('No pude leer el consumo')
  })
})
