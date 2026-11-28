// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never
globalThis.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
} as never
Element.prototype.scrollTo ??= function () {} as never

const { chat, openSessionId, threadItems } = await import('../state/session')
const { default: SessionChatView } = await import('./SessionChatView.vue')

const TITULO = 'Arreglar el cálculo de envío del carrito'
const stubs = { PreguntasDock: true, SessionComposer: true, SubagentesStrip: true, CambiosView: true }

async function montar(desktop: boolean) {
  openSessionId.value = '11111111-1111-4111-8111-111111111111'
  const w = mount(SessionChatView, { props: { desktop }, attachTo: document.body, global: { stubs } })
  await flushPromises()
  Object.assign(chat, { loaded: true, error: null, missing: false })
  chat.head.title = TITULO
  chat.statusLine = { model: 'Opus 5.5' } as never
  threadItems.value = []
  await flushPromises()
  return w
}

afterEach(() => {
  document.body.innerHTML = ''
  openSessionId.value = null
  threadItems.value = []
})

describe('SessionChatView cabecera', () => {
  it('en escritorio el título aparece una sola vez (la miga no lo repite)', async () => {
    const w = await montar(true)
    const veces = w.text().split(TITULO).length - 1
    expect(veces).toBe(1)
    expect(w.find('h1').text()).toBe(TITULO)
    w.unmount()
  })

  it('en el celu la meta arranca plegada y se abre tocando el título', async () => {
    const w = await montar(false)
    const toggle = w.find('[data-meta-toggle]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(w.find('.statline').exists()).toBe(false)
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(w.find('.statline').exists()).toBe(true)
    w.unmount()
  })

  it('en escritorio la meta se ve siempre, sin botón para plegarla', async () => {
    const w = await montar(true)
    expect(w.find('[data-meta-toggle]').exists()).toBe(false)
    expect(w.find('.statline').exists()).toBe(true)
    w.unmount()
  })
})
