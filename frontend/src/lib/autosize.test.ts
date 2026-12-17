import { describe, expect, it } from 'vitest'
import { autosizeArea, topeComposer } from './autosize'

function fake(content: number, boxH = 90) {
  const log: string[] = []
  const box = { offsetHeight: boxH, style: { minHeight: '' } }
  const style = { height: '', minHeight: '400px' }
  const el = {
    style,
    parentElement: box,
    get scrollHeight() {
      log.push(`medir con contenedor min=${box.style.minHeight || 'libre'}, alto=${style.height}, min propio=${style.minHeight || 'css'}`)
      return content
    },
  }
  return { el, box, log }
}

describe('autosizeArea', () => {
  it('mide con el contenedor fijado a su alto, así el chat de arriba no se estira ni pierde el fondo', () => {
    const { el, box, log } = fake(140)
    autosizeArea(el, 200)
    expect(log).toEqual(['medir con contenedor min=90px, alto=0px, min propio=css'])
    expect(el.style.minHeight).toBe('140px')
    expect(el.style.height).toBe('')
    expect(box.style.minHeight).toBe('')
  })
  it('respeta el máximo', () => {
    const { el } = fake(900)
    autosizeArea(el, 200)
    expect(el.style.minHeight).toBe('200px')
  })
  it('sin contenedor igual ajusta', () => {
    const { el } = fake(80)
    autosizeArea({ ...el, scrollHeight: 80, parentElement: null }, 200)
    expect(el.style.minHeight).toBe('80px')
  })
})

describe('topeComposer', () => {
  it('en escritorio manda el tope de líneas', () => {
    expect(topeComposer(22, 900, false)).toBe(22 * 6 + 14)
  })
  it('en celular no pasa del 40% del alto visible (teclado abierto)', () => {
    expect(topeComposer(22, 300, true)).toBe(120)
    expect(topeComposer(22, 800, true)).toBe(22 * 6 + 14)
  })
  it('nunca baja de dos líneas', () => {
    expect(topeComposer(22, 100, true)).toBe(22 * 2 + 14)
  })
})
