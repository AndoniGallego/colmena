import { describe, expect, it } from 'vitest'
import { armarAtajoElegido, armarAtajoWindows, TECLAS_ELEGIBLES } from './atajosWindows'

const k = (o: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; code: string }) => ({
  ctrlKey: !!o.ctrl,
  altKey: !!o.alt,
  shiftKey: !!o.shift,
  metaKey: !!o.meta,
  code: o.code,
})

describe('armarAtajoWindows', () => {
  it('arma el formato de Windows con el orden canónico', () => {
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'KeyN' }))).toBe('Ctrl+Alt+N')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, shift: true, code: 'KeyK' }))).toBe('Ctrl+Alt+Shift+K')
    expect(armarAtajoWindows(k({ ctrl: true, shift: true, code: 'ArrowUp' }))).toBe('Ctrl+Shift+ArrowUp')
    expect(armarAtajoWindows(k({ ctrl: true, shift: true, code: 'Space' }))).toBe('Ctrl+Shift+Space')
    expect(armarAtajoWindows(k({ shift: true, code: 'F12' }))).toBe('Shift+F12')
  })

  it('rechaza lo que la PC rechazaría', () => {
    expect(armarAtajoWindows(k({ ctrl: true, code: 'KeyK' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'KeyQ' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'Digit1' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ alt: true, code: 'F4' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'Delete' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, code: 'Escape' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'Enter' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, code: 'F13' }))).toBe('invalido')
    expect(armarAtajoWindows(k({ code: 'F5' }))).toBe('invalido')
  })

  it('con la tecla Windows no sirve', () => {
    expect(armarAtajoWindows(k({ ctrl: true, alt: true, meta: true, code: 'KeyK' }))).toBe('invalido')
  })

  it('un modificador solo sigue esperando', () => {
    for (const code of ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'])
      expect(armarAtajoWindows(k({ ctrl: true, code }))).toBeNull()
  })
})

describe('armarAtajoElegido', () => {
  it('arma la combinación igual que la captura', () => {
    expect(armarAtajoElegido({ ctrl: true, alt: true, shift: false }, 'KeyK')).toBe('Ctrl+Alt+K')
    expect(armarAtajoElegido({ ctrl: true, alt: false, shift: true }, 'Space')).toBe('Ctrl+Shift+Space')
    expect(armarAtajoElegido({ ctrl: false, alt: false, shift: true }, 'F5')).toBe('Shift+F5')
  })
  it('valida igual: una sola tecla modificadora no alcanza y AltGr es inválido', () => {
    expect(armarAtajoElegido({ ctrl: true, alt: false, shift: false }, 'KeyK')).toBe('invalido')
    expect(armarAtajoElegido({ ctrl: true, alt: true, shift: false }, 'KeyQ')).toBe('invalido')
    expect(armarAtajoElegido({ ctrl: true, alt: true, shift: false }, '')).toBe('invalido')
  })
  it('las teclas elegibles son letras, dígitos, F1-F12, Espacio y flechas', () => {
    expect(TECLAS_ELEGIBLES).toHaveLength(26 + 10 + 12 + 1 + 4)
    expect(TECLAS_ELEGIBLES).toContain('ArrowLeft')
  })
})
