// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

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

let soltar: (v: { ok: true; sesion: string }) => void = () => {}
const postBifurcar = vi.fn(() => new Promise<{ ok: true; sesion: string }>((r) => (soltar = r)))
vi.mock('../state/app', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  postBifurcar: () => postBifurcar(),
}))
vi.mock('../state/notas', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  crearNota: async () => {},
}))

const { chat, openSessionId, threadItems } = await import('../state/session')
const { default: SessionChatView } = await import('./SessionChatView.vue')

const UUID = '00000000-0000-4000-8000-000000000001'

afterEach(() => {
  document.body.innerHTML = ''
  openSessionId.value = null
  threadItems.value = []
})

describe('SessionChatView seguir desde acá (montado)', () => {
  it('el botón del mensaje queda deshabilitado mientras se abre la copia', async () => {
    openSessionId.value = '11111111-1111-4111-8111-111111111111'
    const w = mount(SessionChatView, {
      props: { desktop: true },
      attachTo: document.body,
      global: { stubs: { PreguntasDock: true, SessionComposer: true, SubagentesStrip: true, CambiosView: true } },
    })
    await flushPromises()
    // Sin backend la carga falla: se arma a mano una sesión cargada con un mensaje de Claude.
    Object.assign(chat, { loaded: true, error: null, missing: false })
    threadItems.value = [{ kind: 'claude', text: 'hola', ts: '2026-11-27T10:00:00Z', idx: 1, uuid: UUID }] as never
    await flushPromises()
    const boton = () => w.find('[data-seguir-desde]')
    expect(boton().exists()).toBe(true)
    expect(boton().attributes('disabled')).toBeUndefined()

    await boton().trigger('click')
    await flushPromises()
    ;(document.body.querySelector('[data-seguir-abrir]') as HTMLButtonElement).click()
    await flushPromises()
    expect(postBifurcar).toHaveBeenCalledOnce()
    expect(boton().attributes('disabled')).toBeDefined()

    soltar({ ok: true, sesion: 'nueva' })
    await flushPromises()
    expect(boton().attributes('disabled')).toBeUndefined()
    w.unmount()
  })
})
