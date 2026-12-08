// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import AttachThumbs from './AttachThumbs.vue'

const id = '20261206-101010-mi-clip.mov'

describe('AttachThumbs con video', () => {
  it('muestra el primer cuadro y lo reproduce al tocarlo', async () => {
    const w = mount(AttachThumbs, { props: { ids: [id] } })
    const play = w.get('button.vid')
    expect(play.attributes('aria-label')).toBe('Reproducir video mi-clip.mov')
    expect(w.get('button.vid img').attributes('src')).toBe(`/api/uploads/${id}/poster`)
    expect(w.find('video').exists()).toBe(false)
    await play.trigger('click')
    const v = w.get('video')
    expect(v.attributes('src')).toBe(`/api/uploads/${id}`)
    expect(v.attributes('poster')).toBe(`/api/uploads/${id}/poster`)
    expect(v.attributes()).toHaveProperty('controls')
    expect(v.attributes()).toHaveProperty('playsinline')
  })

  it('sin miniatura cae a un ícono con el nombre', async () => {
    const w = mount(AttachThumbs, { props: { ids: [id] } })
    await w.get('button.vid img').trigger('error')
    expect(w.find('button.vid img').exists()).toBe(false)
    expect(w.get('button.vid').text()).toContain('mi-clip.mov')
  })
})
