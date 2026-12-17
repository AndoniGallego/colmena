// @vitest-environment jsdom
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'

const motion = vi.hoisted(() => ({ soft: true, fromTo: vi.fn(), to: vi.fn() }))
vi.mock('../../motion', () => ({
  gsap: { fromTo: motion.fromTo, to: motion.to, killTweensOf: () => {} },
  isSoft: () => motion.soft,
}))

import { lugarXY } from '../../lib/enjambreMotor'
import NotchCabecera from './NotchCabecera.vue'

enableAutoUnmount(afterEach)

const rect = (left: number, top: number, w: number, h: number) =>
  ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) }) as DOMRect

// Pedido de Ando: Colmena y Meet en las esquinas del panel, que salen de adentro de un anillo de la colmena
// como si los escupiera, y vuelven a entrar al cerrar.
describe('NotchCabecera', () => {
  beforeEach(() => {
    motion.soft = true
    motion.fromTo.mockClear()
    motion.to.mockClear()
  })

  it('no repite el enjambre ni el resumen', () => {
    const w = mount(NotchCabecera, { props: { reunionDisponible: true } })
    expect(w.find('.notch-enjambre').exists()).toBe(false)
    expect(w.find('[data-resumen]').exists()).toBe(false)
  })

  it('Colmena a la izquierda; Meet a la derecha', () => {
    const w = mount(NotchCabecera, { props: { reunionDisponible: true } })
    const orden = w.findAll('button').map((b) => Object.keys(b.attributes()).find((k) => k.startsWith('data-') && !k.startsWith('data-v-') && k !== 'data-anillo'))
    expect(orden).toEqual(['data-abrir-colmena', 'data-reunion'])
  })

  it('sin reunionDisponible no hay Meet', () => {
    const w = mount(NotchCabecera, { props: { reunionDisponible: false } })
    expect(w.find('[data-reunion]').exists()).toBe(false)
    expect(w.findAll('button')).toHaveLength(1)
  })

  it('los íconos tienen aria-label y title, y emiten', async () => {
    const w = mount(NotchCabecera, { props: { reunionDisponible: true } })
    const botones = w.findAll('button')
    expect(botones).toHaveLength(2)
    for (const b of botones) {
      expect(b.attributes('aria-label')).toBeTruthy()
      expect(b.attributes('title')).toBe(b.attributes('aria-label'))
      expect(b.attributes('type')).toBe('button')
      expect(b.classes()).toContain('notch-toque')
    }
    await w.find('[data-reunion]').trigger('click')
    await w.find('[data-abrir-colmena]').trigger('click')
    expect(w.emitted('abrir-reunion')).toHaveLength(1)
    expect(w.emitted('abrir-colmena')).toHaveLength(1)
  })

  it('al aparecer, cada botón sale del centro de su anillo y viaja a su lugar', async () => {
    motion.soft = false
    const pill = document.createElement('div')
    pill.className = 'pill'
    const marca = document.createElement('span')
    marca.className = 'mark-wrap'
    marca.getBoundingClientRect = () => rect(195, 14, 50, 50)
    const lugar = document.createElement('div')
    pill.append(marca, lugar)
    document.body.append(pill)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === marca) return rect(195, 14, 50, 50)
      return this.hasAttribute('data-abrir-colmena') ? rect(12, 21, 36, 36) : rect(380, 21, 36, 36)
    })
    const ver = ref(true)
    const Raiz = defineComponent(() => () => (ver.value ? h(NotchCabecera, { reunionDisponible: true }) : null))
    const w = mount(Raiz, { attachTo: lugar })
    expect(motion.fromTo).toHaveBeenCalledTimes(2)
    const col = w.get('[data-abrir-colmena]').element
    const llamada = motion.fromTo.mock.calls.find((c) => c[0] === col)!
    const i = Number(col.getAttribute('data-anillo'))
    const desde = llamada[1] as { x: number; y: number; scale: number; opacity: number }
    expect(desde.x).toBeCloseTo(195 + lugarXY(i).x - 30, 6)
    expect(desde.y).toBeCloseTo(14 + lugarXY(i).y - 39, 6)
    expect(desde.scale).toBeLessThan(0.5)
    expect(llamada[2]).toMatchObject({ x: 0, y: 0, scale: 1, opacity: 1 })
    // Al cerrar vuelven a entrar a su anillo.
    ver.value = false
    await nextTick()
    expect(motion.to).toHaveBeenCalledTimes(2)
    w.unmount()
    pill.remove()
    vi.restoreAllMocks()
  })

  it('salen de anillos ocupados y avisan cuál suelta cada uno (para que lata)', () => {
    motion.soft = false
    const w = mount(NotchCabecera, { props: { reunionDisponible: true, ocupados: [0, 1, 5] } })
    expect(w.get('[data-abrir-colmena]').attributes('data-anillo')).toBe('5')
    expect(w.get('[data-reunion]').attributes('data-anillo')).toBe('0')
    w.unmount()
  })

  it('al soltar un botón emite el lugar de su anillo', () => {
    motion.soft = false
    const pill = document.createElement('div')
    pill.className = 'pill'
    const marca = document.createElement('span')
    marca.className = 'mark-wrap'
    const lugar = document.createElement('div')
    pill.append(marca, lugar)
    document.body.append(pill)
    const w = mount(NotchCabecera, { props: { reunionDisponible: false, ocupados: [0, 4] }, attachTo: lugar })
    const col = motion.fromTo.mock.calls.find((c) => (c[0] as HTMLElement).hasAttribute('data-abrir-colmena'))!
    ;(col[2] as { onStart: () => void }).onStart()
    expect(w.emitted('suelta')).toEqual([[4]])
    w.unmount()
    pill.remove()
  })

  it('con movimiento reducido aparecen sin viaje', () => {
    mount(NotchCabecera, { props: { reunionDisponible: true } })
    expect(motion.fromTo).not.toHaveBeenCalled()
  })
})
