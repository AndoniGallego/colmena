// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { Voz } from '../state/voz'
import VozButton from './VozButton.vue'

const voz = { snap: ref({ phase: 'idle' }), toggle: () => {} } as unknown as Voz

afterEach(() => { i18n.global.locale.value = 'es' })

describe('VozButton', () => {
  it('el título y la etiqueta salen en el idioma activo', () => {
    const es = mount(VozButton, { props: { voz } }).find('button')
    expect(es.attributes('aria-label')).toBe('Dictar con el micrófono')
    expect(es.attributes('title')).toContain('Dictar (')
    i18n.global.locale.value = 'en'
    const en = mount(VozButton, { props: { voz } }).find('button')
    expect(en.attributes('aria-label')).toBe('Dictate with the microphone')
    expect(en.attributes('title')).toMatch(/^Dictate \(.*transcribed on your laptop/)
    for (const texto of [en.attributes('aria-label')!, en.attributes('title')!]) expect(texto).not.toMatch(/Dictar|micrófono|notebook/)
  })

  it('cada fase tiene su etiqueta en inglés', () => {
    i18n.global.locale.value = 'en'
    const fase = (phase: string) => mount(VozButton, { props: { voz: { snap: ref({ phase }), toggle: () => {} } as unknown as Voz } }).find('button')
    expect(fase('recording').attributes('aria-label')).toBe('Finish and transcribe')
    expect(fase('recording').attributes('title')).toMatch(/^Finish \(.*Esc cancels$/)
    expect(fase('requesting').attributes('aria-label')).toBe('Waiting for microphone permission')
    expect(fase('transcribing').attributes('aria-label')).toBe('Transcribing')
  })
})
