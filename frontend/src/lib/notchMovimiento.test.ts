import { describe, expect, it } from 'vitest'
import {
  anchoPara,
  anchoVentanaFijo,
  cuerpoVisible,
  pillAbierto,
  superaUmbral,
  tamanoAlCambiarFoco,
  UMBRAL_ARRASTRE,
} from './notchMovimiento'

describe('tamanoAlCambiarFoco', () => {
  it('con tamaño previo repite ancho/alto con el foco nuevo', () => {
    expect(tamanoAlCambiarFoco({ ancho: 472, alto: 120 }, true)).toEqual({
      ancho: 472,
      alto: 120,
      foco: true,
    })
    expect(tamanoAlCambiarFoco({ ancho: 472, alto: 120 }, false)).toEqual({
      ancho: 472,
      alto: 120,
      foco: false,
    })
  })

  it('sin tamaño previo no pide nada', () => {
    expect(tamanoAlCambiarFoco(null, true)).toBeNull()
    expect(tamanoAlCambiarFoco(null, false)).toBeNull()
  })
})

describe('anchoVentanaFijo', () => {
  it('en pantalla grande usa el máximo entre panel y aviso (440)', () => {
    expect(anchoVentanaFijo(1920)).toBe(440)
  })

  it('en pantalla chica usa pantalla menos 24', () => {
    expect(anchoVentanaFijo(400)).toBe(376)
  })

  it('coincide con Math.max de anchoPara panel y aviso', () => {
    const p = 800
    expect(anchoVentanaFijo(p)).toBe(Math.max(anchoPara('panel', 0, p), anchoPara('aviso', 0, p)))
  })
})

describe('notchMovimiento arrastre', () => {
  it('el umbral es 5 px', () => {
    expect(UMBRAL_ARRASTRE).toBe(5)
  })

  it('superaUmbral usa la hipotenusa', () => {
    expect(superaUmbral(5, 0)).toBe(false)
    expect(superaUmbral(4, 4)).toBe(true)
    expect(superaUmbral(0, 6)).toBe(true)
  })
})

describe('notchMovimiento visibilidad al cerrar', () => {
  it('cuerpo oculto en cerrado salvo animación de cierre', () => {
    expect(cuerpoVisible('cerrado', false)).toBe(false)
    expect(cuerpoVisible('cerrado', true)).toBe(true)
    expect(cuerpoVisible('panel', false)).toBe(true)
    expect(cuerpoVisible('aviso', false)).toBe(true)
  })

  it('pill abierto coincide con cuerpo durante el cierre', () => {
    expect(pillAbierto('cerrado', false)).toBe(false)
    expect(pillAbierto('cerrado', true)).toBe(true)
    expect(pillAbierto('panel', false)).toBe(true)
    expect(pillAbierto('aviso', true)).toBe(true)
  })
})

describe('notch cerrado: círculo exacto', async () => {
  const m = await import('./notchMovimiento')
  it('alto y ancho cerrados suman el borde igual, y el radio es la mitad', () => {
    const cara = 42 // colmena de 36 (LADO_CERRADO) + 3 px de relleno por lado
    expect(m.altoCerrado(cara)).toBe(m.anchoPara('cerrado', cara, 1920))
    expect(m.RADIO_CERRADO * 2).toBe(m.altoCerrado(cara))
  })
})
