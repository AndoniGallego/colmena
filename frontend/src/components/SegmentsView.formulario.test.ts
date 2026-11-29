// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia
})
import FormularioCard from './FormularioCard.vue'
import SegmentsView from './SegmentsView.vue'
import { parseSegments } from '../lib/segments'

const b = (titulo: string) => '```formulario\n' + JSON.stringify({ titulo, campos: [{ id: 'a', pregunta: 'p', texto: true }] }) + '\n```'

describe('SegmentsView con dos formularios', () => {
  const segments = parseSegments(`${b('Uno')}\n\n${b('Dos')}`)
  const cerrados = (answer: string | null) =>
    mount(SegmentsView, { props: { segments, cmid: 'm1', answer } }).findAllComponents(FormularioCard).map((c) => c.props('cerrado'))

  it('contestar uno no cierra el otro', () => {
    expect(cerrados('Formulario «Uno»:\n- a: x')).toEqual([true, false])
  })
  it('un texto cualquiera cierra los dos', () => {
    expect(cerrados('mejor otra cosa')).toEqual([true, true])
  })
  it('sin respuesta quedan abiertos', () => {
    expect(cerrados(null)).toEqual([false, false])
  })
})
