// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import KanbanCard from './KanbanCard.vue'

const data = { titulo: 'T', columnas: [{ nombre: 'A', tarjetas: [{ texto: 'x' }] }] }

afterEach(() => {
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
})

describe('KanbanCard: foco del scroll horizontal', () => {
  it('sin desborde no entra en el orden de tabulación', () => {
    const w = mount(KanbanCard, { props: { data } })
    expect(w.find('.cols').attributes('tabindex')).toBeUndefined()
  })
  it('con desborde horizontal sí', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 600 })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
    const w = mount(KanbanCard, { props: { data } })
    await nextTick()
    expect(w.find('.cols').attributes('tabindex')).toBe('0')
  })
})

describe('KanbanCard: vuelve a medir si cambian los datos', () => {
  const fijar = (get: () => number) => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
  }
  it('al cambiar las columnas actualiza el foco aunque la caja no cambie de tamaño', async () => {
    let ancho = 300
    fijar(() => ancho)
    const w = mount(KanbanCard, { props: { data } })
    await nextTick()
    expect(w.find('.cols').attributes('tabindex')).toBeUndefined()
    ancho = 900
    await w.setProps({ data: { ...data, columnas: [...data.columnas, { nombre: 'B', tarjetas: [] }] } })
    await nextTick()
    await nextTick()
    expect(w.find('.cols').attributes('tabindex')).toBe('0')
  })
  it('también al cambiar solo las tarjetas de una columna', async () => {
    let ancho = 300
    fijar(() => ancho)
    const w = mount(KanbanCard, { props: { data: { titulo: 'T', columnas: [{ nombre: 'A', tarjetas: [{ texto: 'x' }] }] } } })
    await nextTick()
    ancho = 900
    await w.setProps({ data: { titulo: 'T', columnas: [{ nombre: 'A', tarjetas: [{ texto: 'x' }, { texto: 'y' }] }] } })
    await nextTick()
    await nextTick()
    expect(w.find('.cols').attributes('tabindex')).toBe('0')
  })
})
