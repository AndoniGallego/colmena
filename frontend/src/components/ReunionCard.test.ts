// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../state/app', () => ({ getLibraryCharla: vi.fn() }))

import ReunionCard from './ReunionCard.vue'
import { i18n } from '../i18n'
import { toReunion } from '../lib/reunion'

i18n.global.locale.value = 'es'

const datos = (extra: Record<string, unknown> = {}) =>
  toReunion({ titulo: 'Daily', inicio: 1_795_000_000, fin: 1_795_000_900, duracion_s: 900, repos: [], motivo: 'terminada',
    resumen: ['uno'], pendientes: [], tocadas: [], ...extra })!

describe('ReunionCard', () => {
  it('muestra la nota del respaldo como pista discreta', () => {
    const w = mount(ReunionCard, { props: { data: datos({ nota: 'Lo hizo Claude porque Codex falló' }), itemId: 'x', tieneCharla: false } })
    expect(w.find('.nota-ia').text()).toBe('Lo hizo Claude porque Codex falló')
  })
  it('sin nota no hay pista', () => {
    const w = mount(ReunionCard, { props: { data: datos(), itemId: 'x', tieneCharla: false } })
    expect(w.find('.nota-ia').exists()).toBe(false)
  })
})
