// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { toFormulario } from '../lib/formulario'

vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))
const { default: FormularioCard } = await import('./FormularioCard.vue')

const data = toFormulario({
  titulo: 'Arranque',
  campos: [
    { id: 'base', pregunta: '¿Rama?', opciones: [{ label: 'main' }, { label: 'develop' }] },
    { id: 'nota', pregunta: 'Algo más', texto: true, opcional: true },
  ],
})!

let n = 0
const montar = (props: Record<string, unknown> = {}) => mount(FormularioCard, { props: { data, sig: `t${++n}`, ...props } })

describe('FormularioCard', () => {
  it('Enviar está deshabilitado hasta completar lo obligatorio', async () => {
    const w = montar()
    const enviar = w.find('button[type=submit]')
    expect(enviar.attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('0 de 1')
    await w.findAll('button.opt')[1].trigger('click')
    expect(enviar.attributes('disabled')).toBeUndefined()
    expect(w.text()).toContain('1 de 1')
  })

  it('manda un solo mensaje con id, número y label, y el texto opcional', async () => {
    const w = montar()
    await w.findAll('button.opt')[0].trigger('click')
    await w.find('textarea').setValue('sin tocar el notch')
    await w.find('form').trigger('submit')
    expect(w.emitted('enviar')).toEqual([['Formulario «Arranque»:\n- base: 1. main\n- nota: sin tocar el notch']])
  })

  it('cerrado no deja elegir ni enviar', async () => {
    const w = montar({ cerrado: true })
    await w.findAll('button.opt')[0].trigger('click')
    await w.find('form').trigger('submit')
    expect(w.emitted('enviar')).toBeUndefined()
    expect(w.text()).toContain('Enviado')
  })

  it('el borrador sobrevive al desmontar la tarjeta', async () => {
    const sig = 'borrador-fijo'
    const a = montar({ sig })
    await a.findAll('button.opt')[1].trigger('click')
    a.unmount()
    const b = montar({ sig })
    expect(b.findAll('button.opt')[1].attributes('aria-checked')).toBe('true')
  })

  it('labels repetidos no rompen la tarjeta', async () => {
    const dup = toFormulario({ titulo: 'D', campos: [{ id: 'a', pregunta: 'p', opciones: [{ label: 'igual' }, { label: 'igual' }] }] })!
    const w = mount(FormularioCard, { props: { data: dup, sig: 'dup-1' } })
    await w.findAll('button.opt')[1].trigger('click')
    expect(w.findAll('button.opt')[1].attributes('aria-checked')).toBe('true')
    expect(w.findAll('button.opt')[0].attributes('aria-checked')).toBe('false')
  })

  it('la caja de texto tiene tope de largo', () => {
    expect(montar().find('textarea').attributes('maxlength')).toBe('1000')
  })
})
