// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
const { default: SessionMessage } = await import('./SessionMessage.vue')

afterEach(() => vi.restoreAllMocks())

describe('SessionMessage: entrada sin objetivos inexistentes', () => {
  it.each([
    ['comando con !', { kind: 'user', text: '<bash-input>ls</bash-input>', ts: '', idx: 1 }],
    ['salida de comando', { kind: 'user', text: '<bash-stdout>a</bash-stdout>', ts: '', idx: 2 }],
  ])('%s no avisa «GSAP target not found»', (_n, item) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mount(SessionMessage, { props: { item: item as never } })
    expect(warn.mock.calls.flat().join(' ')).not.toMatch(/GSAP target/)
  })
})
