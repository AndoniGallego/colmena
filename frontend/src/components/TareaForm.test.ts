// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = await vi.hoisted(async () => {
  const { reactive: rx } = await import('vue')
  const { vi: v } = await import('vitest')
  return {
    tareas: rx({ errorForm: '', guardando: false }),
    guardar: v.fn(async () => true),
    getCarpetasRepo: v.fn(async () => [{ ruta: '/r/a', nombre: 'a' }]),
  }
})

vi.mock('../state/tareas', () => ({ guardar: m.guardar, tareas: m.tareas }))
vi.mock('../api/programadasApi', () => ({ getCarpetasRepo: m.getCarpetasRepo }))
vi.mock('../motion', () => ({
  gsap: { fromTo() {}, to() {}, timeline: () => ({ fromTo() {}, to() {} }) },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i') } } }))

import TareaForm from './TareaForm.vue'

const montar = (props: object = {}) =>
  mount(TareaForm, { props: { open: true, programa: null, disponibles: { cursor: true, codex: true, gemini: false, claude: true }, ...props }, global: { stubs: { teleport: true, transition: false } } })

beforeEach(() => {
  m.guardar.mockClear()
  m.tareas.errorForm = ''
})

describe('TareaForm', () => {
  it('sin repo ni pedido no guarda y explica qué falta', async () => {
    const w = await (async () => { const x = montar(); await flushPromises(); return x })()
    await w.find('[data-test="nombre"]').setValue('Revisar')
    await w.find('form').trigger('submit')
    expect(m.guardar).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toMatch(/repo/i)
  })

  it('con todo completo guarda el cuerpo de una tarea diaria', async () => {
    const w = montar()
    await flushPromises()
    await w.find('[data-test="nombre"]').setValue('Revisar')
    await w.find('.carp').trigger('click')
    await w.find('[data-test="pedido"]').setValue('Mirá los MRs')
    await w.find('[data-test="hora"]').setValue('08:15')
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenCalledWith(
      { nombre: 'Revisar', repo: '/r/a', pedido: 'Mirá los MRs', agente: 'claude', modelo: '', cuando: { tipo: 'diaria', hora: '08:15' } },
      undefined,
    )
  })

  it('hora inválida o vacía se rechaza', async () => {
    const w = montar()
    await flushPromises()
    await w.find('[data-test="nombre"]').setValue('X')
    await w.find('.carp').trigger('click')
    await w.find('[data-test="pedido"]').setValue('p')
    await w.find('[data-test="hora"]').setValue('')
    await w.find('form').trigger('submit')
    expect(m.guardar).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toMatch(/hora/i)
  })

  it('el SegControl elige entre la Obrera Claude de pestaña y de fondo; en fondo aparece la IA y se manda el agente', async () => {
    const w = montar()
    await flushPromises()
    expect(w.find('[data-test="ia-fondo"]').exists()).toBe(false)
    expect(w.findAll('button').some((b) => b.text() === 'Obrera Claude (pestaña)')).toBe(true)
    await w.findAll('button').find((b) => b.text() === 'De fondo')!.trigger('click')
    const sel = w.find('[data-test="ia-fondo"]')
    expect(sel.exists()).toBe(true)
    const opciones = sel.findAll('option')
    expect(opciones.map((o) => o.text().split(' — ')[0])).toEqual(['La de Ajustes', 'Obrera Cursor', 'Obrera Codex', 'Obrera Gemini', 'Obrera Claude (de fondo)'])
    expect(opciones[3].attributes('disabled')).toBeDefined()
    expect(opciones[3].text()).toContain('Sin aislamiento')
    expect(opciones[2].text()).not.toContain('—')
    expect(opciones[2].attributes('disabled')).toBeUndefined()
    await w.find('[data-test="nombre"]').setValue('X')
    await w.find('.carp').trigger('click')
    await w.find('[data-test="pedido"]').setValue('p')
    await sel.setValue('codex')
    await w.find('[data-test="modelo"]').setValue('gpt-5')
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ agente: 'codex', modelo: 'gpt-5' }), undefined)
  })

  it('una IA de fondo no disponible queda apagada, avisa con su nombre y no guarda', async () => {
    const w = montar({ disponibles: { cursor: false, codex: true } })
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'De fondo')!.trigger('click')
    const sel = w.find('[data-test="ia-fondo"]')
    expect(sel.findAll('option')[1].attributes('disabled')).toBeDefined()
    await w.find('[data-test="nombre"]').setValue('X')
    await w.find('.carp').trigger('click')
    await w.find('[data-test="pedido"]').setValue('p')
    ;(sel.element as HTMLSelectElement).value = 'cursor'
    await sel.trigger('change')
    expect(w.text()).toContain('Obrera Cursor no está disponible')
    await w.find('form').trigger('submit')
    expect(m.guardar).not.toHaveBeenCalled()
  })

  it('al editar carga los datos de la tarea y manda el id', async () => {
    const programa = { id: 'a'.repeat(32), nombre: 'Vieja', repo: '/r/a', pedido: 'p', agente: 'claude', modelo: '', cuando: { tipo: 'semanal', hora: '18:00', dia: 4 }, pausada: true, proxima: null }
    const w = montar({ programa })
    await flushPromises()
    expect((w.find('[data-test="nombre"]').element as HTMLInputElement).value).toBe('Vieja')
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ cuando: { tipo: 'semanal', hora: '18:00', dia: 4 } }), 'a'.repeat(32))
  })

  it('al editar una tarea de Codex abre en fondo con Codex elegido', async () => {
    const programa = { id: 'a'.repeat(32), nombre: 'V', repo: '/r/a', pedido: 'p', agente: 'codex', modelo: 'm1', cuando: { tipo: 'diaria', hora: '18:00', dia: null }, pausada: true, proxima: null }
    const w = montar({ programa })
    await flushPromises()
    expect((w.find('[data-test="ia-fondo"]').element as HTMLSelectElement).value).toBe('codex')
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenCalledWith(expect.objectContaining({ agente: 'codex', modelo: 'm1' }), 'a'.repeat(32))
  })

  it('al cambiar la IA el modelo viejo se vacía; con la de Ajustes no hay campo de modelo ni se manda', async () => {
    const programa = { id: 'a'.repeat(32), nombre: 'V', repo: '/r/a', pedido: 'p', agente: 'cursor', modelo: 'composer-2.5-fast', cuando: { tipo: 'diaria', hora: '18:00', dia: null }, pausada: true, proxima: null }
    const w = montar({ programa })
    await flushPromises()
    expect((w.find('[data-test="modelo"]').element as HTMLInputElement).value).toBe('composer-2.5-fast')
    await w.find('[data-test="ia-fondo"]').setValue('codex')
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenLastCalledWith(expect.objectContaining({ agente: 'codex', modelo: '' }), 'a'.repeat(32))
    await w.find('[data-test="ia-fondo"]').setValue('')
    expect(w.find('[data-test="modelo"]').exists()).toBe(false)
    await w.find('form').trigger('submit')
    expect(m.guardar).toHaveBeenLastCalledWith(expect.objectContaining({ agente: 'fondo', modelo: '' }), 'a'.repeat(32))
  })

  it('el aviso de IA no disponible está ligado al select y se anuncia', async () => {
    const w = montar({ disponibles: { cursor: false } })
    await flushPromises()
    await w.findAll('button').find((b) => b.text() === 'De fondo')!.trigger('click')
    await w.find('[data-test="ia-fondo"]').setValue('cursor')
    const hint = w.find('[data-test="falta-obrera"]')
    expect(hint.attributes('aria-live')).toBe('polite')
    expect(w.find('[data-test="ia-fondo"]').attributes('aria-describedby')).toBe(hint.attributes('id'))
  })

  it('los campos de texto usan 16px para que iOS no haga zoom', () => {
    const css = readFileSync('src/components/TareaForm.vue', 'utf8')
    const regla = css.match(/input,\n\.sel,\n\.pedido \{[^}]*\}/)?.[0] ?? ''
    expect(regla).toContain('font-size: 16px')
  })
})
