// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { toFormulario } from '../lib/formulario'

vi.mock('../motion', () => ({ gsap: { fromTo: () => {}, from: () => {}, utils: { selector: () => () => [] } }, haptic: vi.fn(), isSoft: () => true, ring: vi.fn(), useGsap: () => ({ run: (fn: () => void) => fn() }) }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))
const { default: FormularioCard } = await import('./FormularioCard.vue')

const data = toFormulario({
  titulo: 'Arranque',
  campos: [
    { id: 'base', pregunta: '¿Rama?', opciones: [{ label: 'main', detalle: 'La de siempre', recomendada: true }, { label: 'develop' }] },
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

  it('muestra el detalle de cada opción y marca la recomendada', () => {
    const w = montar()
    const [a, b] = w.findAll('button.opt')
    expect(a.find('.detalle').text()).toBe('La de siempre')
    expect(a.find('.rec-chip').text()).toBe('Recomendada')
    expect(b.find('.detalle').exists()).toBe(false)
    expect(b.find('.rec-chip').exists()).toBe(false)
  })

  it('al elegir, la elegida lleva ✓, las otras se atenúan y la pregunta queda respondida', async () => {
    const w = montar()
    await w.findAll('button.opt')[1].trigger('click')
    const [a, b] = w.findAll('button.opt')
    expect(b.classes()).toContain('on')
    expect(b.find('.marca').exists()).toBe(true)
    expect(a.classes()).toContain('dim')
    expect(w.findAll('fieldset.campo')[0].classes()).toContain('hecho')
  })

  it('la barrita de avance sigue lo obligatorio', async () => {
    const w = montar()
    const barra = w.find('[role=progressbar]')
    expect(barra.attributes('aria-valuenow')).toBe('0')
    expect(barra.attributes('aria-valuemax')).toBe('1')
    await w.findAll('button.opt')[0].trigger('click')
    expect(barra.attributes('aria-valuenow')).toBe('1')
  })

  it('el botón Enviar se marca listo cuando no falta nada', async () => {
    const w = montar()
    expect(w.find('form').classes()).not.toContain('listo')
    await w.findAll('button.opt')[0].trigger('click')
    expect(w.find('form').classes()).toContain('listo')
  })

  it('al enviar se pliega a un resumen de lo respondido', async () => {
    const w = montar()
    await w.findAll('button.opt')[1].trigger('click')
    await w.find('form').trigger('submit')
    expect(w.find('fieldset').exists()).toBe(false)
    const resumen = w.find('.resumen')
    expect(resumen.text()).toContain('¿Rama?')
    expect(resumen.text()).toContain('develop')
  })

  it('ya contestado (al volver a abrir el chat) muestra el resumen desde la respuesta', () => {
    const w = montar({ cerrado: true, respuesta: 'Formulario «Arranque»:\n- base: 1. main\n- nota: (sin respuesta)' })
    expect(w.find('fieldset').exists()).toBe(false)
    expect(w.find('.resumen').text()).toContain('main')
    expect(w.find('.resumen').text()).not.toContain('Algo más')
  })

  it('cerrado por otro mensaje mantiene los campos, sin resumen', () => {
    const w = montar({ cerrado: true, respuesta: 'otra cosa' })
    expect(w.find('.resumen').exists()).toBe(false)
    expect(w.find('fieldset').exists()).toBe(true)
  })
})
