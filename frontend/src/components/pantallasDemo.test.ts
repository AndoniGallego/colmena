// @vitest-environment jsdom
import { h } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import { crearFetchDemo } from '../mock/rutasDemo'
import { cargarIndice } from '../state/indice'
import { abrirDespertar } from '../state/despertadores'
import { abrirMudarTodas, refreshMudanza } from '../state/mudanza'

vi.hoisted(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia
})

vi.mock('../lib/viewport', async () => ({ desktop: (await import('vue')).ref(false) }))
vi.mock('../lib/keyboard', () => ({ useKeyboard: () => ({ open: { value: false }, height: { value: null }, top: { value: 0 } }) }))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render: () => h('i', { class: 'icon' }) } }))
vi.mock('./ViewFrame.vue', () => ({ default: { template: '<div><slot name="back" /><slot /></div>' } }))

import KitView from './KitView.vue'
import TareasView from './TareasView.vue'
import EntornosView from './EntornosView.vue'
import UsoPlanPill from './UsoPlanPill.vue'
import IasSection from './IasSection.vue'
import OrdenarMemorias from './OrdenarMemorias.vue'
import CambiosCommit from './CambiosCommit.vue'
import DespertarSheet from './DespertarSheet.vue'
import MudanzaSheet from './MudanzaSheet.vue'

enableAutoUnmount(afterEach)

const no404: string[] = []

beforeEach(() => {
  i18n.global.locale.value = 'es'
  no404.length = 0
  const demo = crearFetchDemo()
  vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => {
    const r = await demo(...a)
    if (r.status === 404) no404.push(`${(a[1] as RequestInit | undefined)?.method ?? 'GET'} ${String(a[0])}`)
    return r
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const texto = (w: { text: () => string }) => `${w.text()} ${document.body.textContent ?? ''}`
const sinError = (t: string) => {
  expect(no404).toEqual([])
  expect(t).not.toContain('No disponible en la demo')
}

describe('pantallas del menú en la demo', () => {
  it('KitView', async () => {
    const w = mount(KitView, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(w.find('[data-test="estado"]').exists()).toBe(true)
  })

  it('TareasView con TrabajadoresCursor real', async () => {
    const w = mount(TareasView, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(texto(w)).toContain('Actualizar dependencias')
  })

  it('EntornosView', async () => {
    const w = mount(EntornosView, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(w.findAll('.en-card').length).toBeGreaterThan(0)
  })

  it('UsoPlanPill', async () => {
    const w = mount(UsoPlanPill, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(w.find('.uso-plan').exists()).toBe(true)
  })

  it('IasSection', async () => {
    const w = mount(IasSection, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(w.find('[data-trabajo="obrera"]').exists()).toBe(true)
  })

  it('OrdenarMemorias', async () => {
    const w = mount(OrdenarMemorias, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(texto(w)).toContain('Los pagos se reintentan tres veces')
  })

  it('CambiosCommit', async () => {
    await cargarIndice('demo')
    const w = mount(CambiosCommit, { props: { sid: 'demo', desktop: false }, attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(texto(w)).toContain('carrito.ts')
  })

  it('DespertarSheet', async () => {
    abrirDespertar('wP:p1', 'Backend')
    const w = mount(DespertarSheet, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(texto(w)).toContain('Mirá si el pipeline terminó')
  })

  it('MudanzaSheet', async () => {
    await refreshMudanza()
    abrirMudarTodas()
    const w = mount(MudanzaSheet, { attachTo: document.body })
    await flushPromises()
    sinError(texto(w))
    expect(texto(w)).toContain('Portada de la tienda')
  })
})
