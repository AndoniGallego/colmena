// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../motion', () => ({
  gsap: { set() {}, killTweensOf() {}, to: () => ({}), fromTo: () => ({}) },
  isSoft: () => true,
}))
vi.mock('../../state/notch', () => ({
  puente: () => ({ enPrograma: false, tamano() {}, forma() {}, arrastrar() {} }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({ duracionEnCurso: () => null, ATRIBUTO_SALIENDO: 'data-saliendo' }))

import NotchPill from './NotchPill.vue'

const observados: Element[] = []

afterEach(() => {
  vi.unstubAllGlobals()
  observados.length = 0
  document.body.innerHTML = ''
})

// La barra (slot pie) aparece y desaparece con el panel: su alto también tiene que mover la pastilla.
describe('NotchPill y el pie que aparece después de montar', () => {
  it('observa el pie nuevo con el ResizeObserver', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(el: Element) {
          observados.push(el)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    Object.defineProperty(window, 'screen', { configurable: true, value: { availWidth: 1920, availHeight: 1080 } })
    const conPie = ref(false)
    const Raiz = defineComponent({
      setup: () => () =>
        h(NotchPill, { modo: 'panel', foco: false }, {
          cara: () => h('span', 'c'),
          cuerpo: () => h('p', 'cuerpo'),
          ...(conPie.value ? { pie: () => h('div', { class: 'mi-barra' }, 'barra') } : {}),
        }),
    })
    const w = mount(Raiz, { attachTo: document.body })
    await nextTick()
    expect(w.find('.pie').exists()).toBe(false)
    conPie.value = true
    await nextTick()
    await nextTick()
    const pie = w.get('.pie').element
    expect(observados).toContain(pie)
    w.unmount()
  })
})
