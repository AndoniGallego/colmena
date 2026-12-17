// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api, Diario } from '../../api/types'
import type { Puente } from '../../lib/notchPuente'

vi.hoisted(() => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

const mov = vi.hoisted(() => ({
  soft: false,
  plegar: vi.fn(() => ({ eventCallback: (_n: string, fn: () => void) => fn() })),
  animarFlip: vi.fn(() => null),
  salirTarjeta: vi.fn(async () => undefined),
  entrarTarjeta: vi.fn(() => null),
  dibujarTilde: vi.fn(() => null),
}))

vi.mock('../../motion', () => ({
  gsap: { killTweensOf: vi.fn(), fromTo: vi.fn() },
  haptic: vi.fn(),
  isSoft: () => mov.soft,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({
  DUR: { entra: 0.32, suave: 0.15 },
  plegar: mov.plegar,
  animarFlip: mov.animarFlip,
  salirTarjeta: mov.salirTarjeta,
  entrarTarjeta: mov.entrarTarjeta,
  dibujarTilde: mov.dibujarTilde,
  medirTops: () => new Map(),
  desplazamientosFlip: () => [],
}))

const api = vi.hoisted(() => ({ getDiario: vi.fn(), refrescarDiario: vi.fn() }))

const { init } = await import('../../state/app')
const { setPuente, enfocarBarra } = await import('../../state/notch')
const { ayerAbierto, diario, errorAbrir, falloDiario } = await import('../../state/notchHoy')
const { default: NotchHoy } = await import('./NotchHoy.vue')

function diarioDe(over: Partial<Diario> = {}): Diario {
  return {
    dia: '2026-12-15',
    generado: null,
    estado: 'listo',
    fuentes: { colmena: { estado: 'ok', detalle: '' }, jira: { estado: 'ok', detalle: '' } },
    hoy: [],
    ayer: [],
    hosts: ['ejemplo.atlassian.net'],
    redaccion: 'llm',
    aviso: null,
    ...over,
  }
}

let puente: { abrirUrl: ReturnType<typeof vi.fn> }

beforeEach(() => {
  vi.clearAllMocks()
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  mov.soft = false
  diario.value = null
  falloDiario.value = false
  ayerAbierto.value = false
  api.refrescarDiario.mockResolvedValue(diarioDe())
  init({ getDiario: api.getDiario, refrescarDiario: api.refrescarDiario } as unknown as Api)
  puente = { abrirUrl: vi.fn() }
  setPuente({ enPrograma: true, abrirColmena: vi.fn(), ...puente } as unknown as Puente)
})

async function montar(d: Diario | Error) {
  if (d instanceof Error) api.getDiario.mockRejectedValue(d)
  else api.getDiario.mockResolvedValue(d)
  const w = mount(NotchHoy, { attachTo: document.body })
  await flushPromises()
  return w
}

describe('NotchHoy', () => {
  it('si la app no pudo abrir un MR o un ticket, lo dice en Hoy', async () => {
    const w = await montar(diarioDe())
    expect(w.find('[data-error-abrir]').exists()).toBe(false)
    errorAbrir.value = true
    await flushPromises()
    expect(w.get('[data-error-abrir]').attributes('role')).toBe('alert')
    expect(w.get('[data-error-abrir]').text()).toMatch(/No pude abrirlo|Couldn't open it/)
    errorAbrir.value = false
  })

  it('al montar pide el diario de hoy', async () => {
    await montar(diarioDe())
    expect(api.getDiario).toHaveBeenCalledWith()
  })

  it('vacío: el texto aprobado, y tocarlo lleva el cursor a la barra', async () => {
    const w = await montar(diarioDe())
    const vacio = w.get('button.vacio')
    expect(vacio.text()).toBe('No hay nada anotado para hoy. ¿Qué tomás?')
    const antes = enfocarBarra.value
    await vacio.trigger('click')
    expect(enfocarBarra.value).toBe(antes + 1)
  })

  it('sin diario: "No pude armar el diario" con reintentar, que lo vuelve a armar', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const w = await montar(new TypeError('Failed to fetch'))
    expect(w.text()).toContain('No pude armar el diario')
    expect(w.find('button.vacio').exists()).toBe(false)
    await w.get('[data-sin-diario] button').trigger('click')
    await flushPromises()
    expect(api.refrescarDiario).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('Jira caído: "Jira no respondió · reintentar"; reintentar lo vuelve a armar', async () => {
    const w = await montar(
      diarioDe({
        hoy: [{ id: 'h1', texto: 'Seguir PS9-97', tipo: 'seguir', ref: null }],
        fuentes: { colmena: { estado: 'ok', detalle: '' }, jira: { estado: 'fallo', detalle: 'timeout' } },
      }),
    )
    const linea = w.get('[data-fuente="jira"]')
    expect(linea.text()).toBe('Jira no respondió · reintentar')
    await linea.get('button').trigger('click')
    expect(api.refrescarDiario).toHaveBeenCalledTimes(1)
  })

  it('Jira sin configurar se dice así, sin reintentar ni como error', async () => {
    const w = await montar(diarioDe({ fuentes: { jira: { estado: 'sin_configurar', detalle: '' } } }))
    const linea = w.get('[data-fuente="jira"]')
    expect(linea.text()).toBe('Jira sin configurar')
    expect(linea.find('button').exists()).toBe(false)
  })

  it('una fuente cargando se dice', async () => {
    const w = await montar(diarioDe({ fuentes: { engram: { estado: 'cargando', detalle: '' } } }))
    expect(w.get('[data-fuente="engram"]').text()).toBe('Engram cargando…')
  })

  it('armando: "Armando el día…" con renglones esqueleto', async () => {
    const w = await montar(diarioDe({ estado: 'armando' }))
    expect(w.text()).toContain('Armando el día…')
    expect(w.findAll('[data-esqueleto]').length).toBeGreaterThan(0)
  })

  it('los renglones van con su marca; tocar uno de sesión que no está no hace nada', async () => {
    const w = await montar(diarioDe({ hoy: [{ id: 'h1', texto: 'Seguir PS9-97', tipo: 'seguir', ref: 'cerrada' }] }))
    const r = w.get('[data-renglon="h1"]')
    expect(r.text()).toContain('Seguir PS9-97')
    expect(r.find('.marca').exists()).toBe(true)
    expect(r.find('button').exists()).toBe(false)
  })

  it('un ticket con una URL fuera de los hosts no abre nada', async () => {
    const w = await montar(
      diarioDe({ hoy: [{ id: 'k1', texto: 'PS9-1', tipo: 'ticket', ref: 'PS9-1', url: 'https://malo.example.com/browse/PS9-1' }] }),
    )
    await w.get('[data-renglon="k1"]').trigger('click')
    await w.get('[data-renglon="k1"] .texto').trigger('click')
    expect(puente.abrirUrl).not.toHaveBeenCalled()
  })

  it('un ticket de un host permitido se abre en el navegador', async () => {
    const url = 'https://ejemplo.atlassian.net/browse/PS9-1'
    const w = await montar(diarioDe({ hoy: [{ id: 'k1', texto: 'PS9-1', tipo: 'ticket', ref: 'PS9-1', url }] }))
    await w.get('[data-renglon="k1"] button').trigger('click')
    expect(puente.abrirUrl).toHaveBeenCalledWith(url)
  })

  it('"ver ayer" despliega el bloque Ayer y pasa a "ocultar ayer"', async () => {
    const w = await montar(diarioDe({ ayer: [{ texto: 'MR !105 pusheado', estado: 'espera a Infra' }] }))
    const link = w.get('button.ver-ayer')
    expect(link.text()).toBe('Ver ayer')
    expect(w.find('[data-ayer]').exists()).toBe(false)
    await link.trigger('click')
    await nextTick()
    expect(w.get('[data-ayer]').text()).toContain('MR !105 pusheado')
    expect(link.text()).toBe('Ocultar ayer')
    expect(link.attributes('aria-expanded')).toBe('true')
    expect(mov.plegar).toHaveBeenCalledWith(w.get('[data-ayer]').element, true, false, expect.anything())
    await link.trigger('click')
    await flushPromises()
    expect(w.find('[data-ayer]').exists()).toBe(false)
    expect(link.text()).toBe('Ver ayer')
  })

  it('el aviso del diario se muestra', async () => {
    const w = await montar(diarioDe({ aviso: 'No pude redactar el diario' }))
    expect(w.text()).toContain('No pude redactar el diario')
  })
})

const getClientRectsOriginal = Element.prototype.getClientRects
afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
})
