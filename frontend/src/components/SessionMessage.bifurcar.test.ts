// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never

vi.mock('../state/notas', async () => {
  const { shallowRef } = await import('vue')
  return { notas: shallowRef([]), crearNota: async () => {} }
})
const { default: SessionMessage } = await import('./SessionMessage.vue')

const UUID = '00000000-0000-4000-8000-000000000001'
const item = (kind: string, extra: Record<string, unknown> = {}) =>
  ({ kind, text: 'hola', ts: '2026-11-18T10:00:00Z', idx: 1, ...extra }) as never
const montar = (it: never, extra: Record<string, unknown> = { sessionId: 's1' }) =>
  mount(SessionMessage, { props: { item: it, quiet: true, ...extra }, attachTo: document.body })

afterEach(() => {
  document.body.innerHTML = ''
})

describe('SessionMessage seguir desde acá', () => {
  it('aparece en mensajes tuyos y de Claude que tienen uuid', () => {
    expect(montar(item('claude', { uuid: UUID })).find('[data-seguir-desde]').exists()).toBe(true)
    expect(montar(item('user', { uuid: UUID })).find('[data-seguir-desde]').exists()).toBe(true)
  })

  it('no aparece sin uuid ni sin sesión', () => {
    expect(montar(item('claude')).find('[data-seguir-desde]').exists()).toBe(false)
    expect(montar(item('claude', { uuid: UUID }), {}).find('[data-seguir-desde]').exists()).toBe(false)
  })

  it('al tocarlo le pide a la lista seguir desde ese mensaje', async () => {
    const w = montar(item('claude', { uuid: UUID }))
    await w.find('[data-seguir-desde]').trigger('click')
    const [uuid, boton] = w.emitted('seguir')![0] as [string, HTMLElement]
    expect(uuid).toBe(UUID)
    expect(boton).toBe(w.find('[data-seguir-desde]').element)
  })

  it('el mensaje no trae hoja ni zona de avisos propias', async () => {
    const w = montar(item('claude', { uuid: UUID }))
    await w.find('[data-seguir-desde]').trigger('click')
    expect(document.body.querySelector('[data-seguir-abrir]')).toBeNull()
    expect(w.find('[aria-live]').exists()).toBe(false)
  })

  it('mientras la lista abre la copia el botón queda deshabilitado', () => {
    const w = montar(item('claude', { uuid: UUID }), { sessionId: 's1', abriendoCopia: true })
    expect(w.find('[data-seguir-desde]').attributes('disabled')).toBeDefined()
  })
})
