import { describe, expect, it } from 'vitest'
import { atajoPedido } from './atajosPedido'

const div = () => ({ tagName: 'DIV', isContentEditable: false }) as unknown as EventTarget
const tecla = (key: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; isComposing: boolean; defaultPrevented: boolean; target: EventTarget }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  target: div(),
  ...o,
})
const libre = { aceptarConAtajo: true }

describe('atajoPedido', () => {
  it('Ctrl+Enter y ⌘+Enter aceptan; Esc nunca rechaza', () => {
    expect(atajoPedido(tecla('Enter', { ctrlKey: true }), libre)).toBe('aceptar')
    expect(atajoPedido(tecla('Enter', { metaKey: true }), libre)).toBe('aceptar')
    expect(atajoPedido(tecla('Escape'), libre)).toBeNull()
  })
  it('con el foco en un botón que no es el de aceptar, Ctrl+Enter no acepta', () => {
    const rechazar = { tagName: 'BUTTON', isContentEditable: false, dataset: {} } as unknown as EventTarget
    const aceptar = { tagName: 'BUTTON', isContentEditable: false, dataset: { aceptar: '' } } as unknown as EventTarget
    expect(atajoPedido(tecla('Enter', { ctrlKey: true, target: rechazar }), libre)).toBeNull()
    expect(atajoPedido(tecla('Enter', { ctrlKey: true, target: aceptar }), libre)).toBe('aceptar')
  })
  it('Enter solo, Shift+Esc u otras teclas no hacen nada', () => {
    expect(atajoPedido(tecla('Enter'), libre)).toBeNull()
    expect(atajoPedido(tecla('Escape', { shiftKey: true }), libre)).toBeNull()
    expect(atajoPedido(tecla('a', { ctrlKey: true }), libre)).toBeNull()
  })
  it('una acción peligrosa no se acepta con atajo', () => {
    const peligro = { aceptarConAtajo: false }
    expect(atajoPedido(tecla('Enter', { ctrlKey: true }), peligro)).toBeNull()
  })
  it('escribiendo en un textarea o input no se dispara nada', () => {
    for (const tagName of ['TEXTAREA', 'INPUT', 'SELECT']) {
      const target = { tagName, isContentEditable: false } as unknown as EventTarget
      expect(atajoPedido(tecla('Enter', { ctrlKey: true, target }), libre)).toBeNull()
      expect(atajoPedido(tecla('Escape', { target }), libre)).toBeNull()
    }
    const editable = { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget
    expect(atajoPedido(tecla('Escape', { target: editable }), libre)).toBeNull()
  })
  it('composición de IME o evento ya atendido: nada', () => {
    expect(atajoPedido(tecla('Enter', { ctrlKey: true, isComposing: true }), libre)).toBeNull()
    expect(atajoPedido(tecla('Escape', { defaultPrevented: true }), libre)).toBeNull()
  })
})
