// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
})
import AttachChip from './AttachChip.vue'
import type { Attachment } from '../state/attachments'

const base = (over: Partial<Attachment>): Attachment => ({
  key: 'a1', name: 'IMG_0001.MOV', size: 52_000_000, kind: 'video', status: 'uploading', progress: 0.3,
  file: new File(['x'], 'IMG_0001.MOV'), ...over,
})

describe('AttachChip con video', () => {
  it('mientras se prepara dice "Preparando video…" con el porcentaje', () => {
    const w = mount(AttachChip, { props: { item: base({ status: 'preparing', progress: 0.42, id: '20261206-101010-img-0001.mov' }) } })
    expect(w.get('.chip').attributes('data-st')).toBe('preparing')
    expect(w.get('.meta').text()).toBe('Preparando video… 42%')
    expect(w.find('.veil svg').exists()).toBe(true)
    expect(w.find('.thumb img').exists()).toBe(false)
  })

  it('listo muestra el primer cuadro como miniatura', () => {
    const w = mount(AttachChip, { props: { item: base({ status: 'ready', progress: 1, id: '20261206-101010-img-0001.mov' }) } })
    expect(w.get('.thumb img').attributes('src')).toBe('/api/uploads/20261206-101010-img-0001.mov/poster')
  })

  it('si falla muestra el motivo', () => {
    const w = mount(AttachChip, { props: { item: base({ status: 'error', error: 'el video supera los 10 minutos' }) } })
    expect(w.get('.meta').text()).toBe('el video supera los 10 minutos')
  })
})
