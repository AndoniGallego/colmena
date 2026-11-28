import { describe, expect, it } from 'vitest'
import { accionAlAbrirReunion, contarNuevas, debeLatir, PUERTA_CERRADA, reducirPuerta, reunionViva } from './notchReunionVentana'

describe('reunionViva', () => {
  it('escuchando, pausada, sin PC y llena siguen vivas', () => {
    for (const e of ['escuchando', 'pausada', 'sin_pc', 'llena']) expect(reunionViva(e), e).toBe(true)
  })
  it('inactiva, guardándose o guardada ya no', () => {
    for (const e of ['inactiva', 'terminando', 'guardada']) expect(reunionViva(e), e).toBe(false)
  })
})

describe('accionAlAbrirReunion', () => {
  it('con una reunión viva en la app de Windows trae la ventana Reunión', () => {
    expect(accionAlAbrirReunion({ estadoReunion: 'escuchando', enPrograma: true })).toBe('mostrar_ventana')
    expect(accionAlAbrirReunion({ estadoReunion: 'pausada', enPrograma: true })).toBe('mostrar_ventana')
  })
  it('sin reunión viva abre la vista de reunión del notch', () => {
    expect(accionAlAbrirReunion({ estadoReunion: 'inactiva', enPrograma: true })).toBe('vista')
    expect(accionAlAbrirReunion({ estadoReunion: 'guardada', enPrograma: true })).toBe('vista')
  })
  it('fuera de la app de Windows abre la vista', () => {
    expect(accionAlAbrirReunion({ estadoReunion: 'escuchando', enPrograma: false })).toBe('vista')
  })
})

describe('contarNuevas', () => {
  const lineas = [
    { id: 'a', tipo: 'pregunta' },
    { id: 'b', tipo: 'requerimiento' },
    { id: 'c', tipo: 'clave' },
    { id: 'd', tipo: 'manual' },
  ]
  it('cuenta preguntas y pedidos que no estaban', () => {
    expect(contarNuevas(lineas, new Set(['a']))).toBe(1)
    expect(contarNuevas(lineas, new Set())).toBe(2)
    expect(contarNuevas([], new Set())).toBe(0)
  })
})

describe('debeLatir', () => {
  it('late solo cuando sube y no hay menos movimiento', () => {
    expect(debeLatir(0, 1, false)).toBe(true)
    expect(debeLatir(1, 1, false)).toBe(false)
    expect(debeLatir(2, 1, false)).toBe(false)
    expect(debeLatir(0, 1, true)).toBe(false)
  })
})

describe('reducirPuerta', () => {
  const frente = { visible: true, cara: 'frente', sale: false } as const
  const dorso = { visible: true, cara: 'dorso', sale: false } as const
  it('al llegar la abejita se ve el frente (el botón Reunión) y al guardarse gira al dorso', () => {
    expect(reducirPuerta(PUERTA_CERRADA, 'llega')).toEqual(frente)
    expect(reducirPuerta(frente, 'en_notch')).toEqual(dorso)
  })
  it('sin abejita (o con una app vieja) la pastilla aparece directo del lado del dorso', () => {
    expect(reducirPuerta(PUERTA_CERRADA, 'en_notch')).toEqual(dorso)
  })
  it('un llega repetido no da vuelta una pastilla que ya se ve', () => {
    expect(reducirPuerta(dorso, 'llega')).toEqual(dorso)
  })
  it('al tocarla gira de vuelta al frente y al terminar de girar se va', () => {
    const girando = reducirPuerta(dorso, 'tocar')
    expect(girando).toEqual({ visible: true, cara: 'frente', sale: true })
    expect(reducirPuerta(girando, 'girada')).toEqual(PUERTA_CERRADA)
  })
  it('mientras gira para salir, el aviso de que salió no la corta', () => {
    const girando = reducirPuerta(dorso, 'tocar')
    expect(reducirPuerta(girando, 'fuera')).toEqual(girando)
    expect(reducirPuerta(girando, 'tocar')).toEqual(girando)
  })
  it('si sale sin tocarla (cierre de la reunión) se va enseguida', () => {
    expect(reducirPuerta(dorso, 'fuera')).toEqual(PUERTA_CERRADA)
    expect(reducirPuerta(frente, 'fuera')).toEqual(PUERTA_CERRADA)
  })
  it('tocar o girar sin pastilla no hace nada', () => {
    expect(reducirPuerta(PUERTA_CERRADA, 'tocar')).toEqual(PUERTA_CERRADA)
    expect(reducirPuerta(dorso, 'girada')).toEqual(dorso)
    expect(reducirPuerta(frente, 'tocar')).toEqual(frente)
  })
})
