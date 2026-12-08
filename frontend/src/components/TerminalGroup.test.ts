// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../i18n'
import type { Terminal } from '../api/types'
vi.mock('./TerminalRow.vue', () => ({ default: { name: 'TerminalRow', template: '<i />' } }))
const { default: TerminalGroup } = await import('./TerminalGroup.vue')

const terms = (n: number) => Array.from({ length: n }, (_, i) => ({ pane_id: `p${i}` }) as unknown as Terminal)
const montar = (n: number) => mount(TerminalGroup, { props: { terminals: terms(n), collapsible: true }, global: { stubs: { TerminalRow: true } } })

afterEach(() => { i18n.global.locale.value = 'es' })

describe('TerminalGroup', () => {
  it('el conteo sigue el idioma y el plural', () => {
    expect(montar(1).text()).toContain('1 terminal')
    expect(montar(3).text()).toContain('3 terminales')
    i18n.global.locale.value = 'en'
    expect(montar(1).text()).toContain('1 terminal')
    expect(montar(3).text()).toContain('3 terminals')
    expect(montar(3).text()).not.toContain('terminales')
  })
})
