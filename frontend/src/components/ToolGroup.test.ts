// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { IndexedItem } from '../lib/transcript'
import src from './ToolGroup.vue?raw'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
vi.mock('../motion', () => ({ gsap: { from: vi.fn() }, isSoft: () => true, useGsap: () => ({ run: (fn: () => unknown) => fn() }) }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

const { default: ToolGroup } = await import('./ToolGroup.vue')

const tool = (idx: number, summary: string): IndexedItem => ({ kind: 'tool', text: '', name: 'Read', summary, ts: '', idx })
const tools = [tool(1, 'a.ts'), tool(2, 'b.ts'), tool(3, 'c.ts'), tool(4, 'd.ts')]

describe('ToolGroup', () => {
  it('cerrado no hay pliegue en el DOM (ni fila de gap); al tocar Mostrar entra cerrado y se abre', async () => {
    const w = mount(ToolGroup, { props: { tools }, attachTo: document.body })
    expect(w.find('.fold').exists()).toBe(false)
    const more = w.find('button.more')
    expect(more.attributes('aria-expanded')).toBe('false')
    await more.trigger('click')
    await nextTick()
    const fold = w.find('.fold')
    expect(fold.exists()).toBe(true)
    expect(fold.findAll('li')).toHaveLength(3)
    expect(fold.classes()).toContain('open')
    expect(fold.attributes('inert')).toBeUndefined()
    expect(more.attributes('aria-expanded')).toBe('true')
    w.unmount()
  })

  it('al cerrar mantiene el pliegue hasta que termina la transición y después lo saca del DOM', async () => {
    const w = mount(ToolGroup, { props: { tools }, attachTo: document.body })
    await w.find('button.more').trigger('click')
    await nextTick()
    await w.find('button.more').trigger('click')
    expect(w.find('.fold').exists()).toBe(true)
    expect(w.find('.fold').classes()).not.toContain('open')
    expect(w.find('.fold').attributes('inert')).toBeDefined()
    await w.find('.fold').trigger('transitionend', { propertyName: 'grid-template-rows' })
    expect(w.find('.fold').exists()).toBe(false)
    w.unmount()
  })

  it('la última queda siempre a la vista, fuera del pliegue', () => {
    const w = mount(ToolGroup, { props: { tools } })
    const ultima = w.find('li.last')
    expect(ultima.text()).toContain('d.ts')
    expect(ultima.element.closest('.fold')).toBeNull()
  })

  it('con menos de 3 no hay pliegue', () => {
    const w = mount(ToolGroup, { props: { tools: tools.slice(0, 2) } })
    expect(w.find('.fold').exists()).toBe(false)
    expect(w.findAll('li')).toHaveLength(2)
  })

  it('abre con altura (grid-template-rows 0fr a 1fr con --mov-entra) y el hover va solo con puntero fino', () => {
    expect(src).toMatch(/\.fold\s*\{[^}]*grid-template-rows:\s*0fr[^}]*transition:\s*grid-template-rows[^;]*var\(--mov-entra\)/)
    expect(src).toMatch(/\.fold\.open\s*\{[^}]*grid-template-rows:\s*1fr/)
    const fuera = src.replace(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[\s\S]*?\n\}/g, '')
    expect(fuera).not.toMatch(/\.more:hover/)
    expect(src).toMatch(/@media \(hover: hover\) and \(pointer: fine\)\s*\{[\s\S]*\.more:hover/)
  })
})
