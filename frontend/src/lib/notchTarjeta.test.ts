import { describe, expect, it } from 'vitest'
import type { BloquePregunta } from '../api/types'
import type { CampoFormulario } from './formulario'
import type { FormaRespuesta } from './notchRespuesta'
import { MAX_TARJETAS, respuestaPasos, vistaDe } from './notchTarjeta'

const op = (pregunta: string, labels: string[]): BloquePregunta => ({
  tipo: 'opciones',
  pregunta,
  opciones: labels.map((label) => ({ label, detalle: '', recomendada: false })),
})

const campo = (id: string): CampoFormulario => ({
  id,
  pregunta: `¿${id}?`,
  opciones: [{ label: 'Sí', detalle: '', recomendada: false }],
  texto: false,
  opcional: false,
})

const form = (n: number): BloquePregunta => ({
  tipo: 'formulario',
  titulo: 'Datos',
  campos: Array.from({ length: n }, (_, k) => campo(`c${k + 1}`)),
})

const opciones: FormaRespuesta = { tipo: 'opciones', pregunta: '¿Seguimos?', opciones: ['Sí', 'No'], otro: true, via: 'sesion' }
const abrir: FormaRespuesta = { tipo: 'abrir', motivo: 'x' }

describe('vistaDe', () => {
  it('un solo bloque de opciones deja la forma de opciones de hoy', () => {
    expect(vistaDe(opciones, [op('¿Seguimos?', ['Sí', 'No'])])).toEqual(opciones)
  })

  it('tres bloques de opciones → pasos desde el primero', () => {
    const bloques = [op('a', ['1']), op('b', ['2']), op('c', ['3'])]
    expect(vistaDe(abrir, bloques)).toEqual({ tipo: 'pasos', bloques, paso: 0 })
  })

  it('un formulario de 3 campos → formulario', () => {
    const v = vistaDe(abrir, [form(3)])
    expect(v.tipo).toBe('formulario')
    if (v.tipo === 'formulario') expect(v.formulario.campos.map((c) => c.id)).toEqual(['c1', 'c2', 'c3'])
  })

  it('un formulario de 4 campos → abrir con "Responder en Colmena"', () => {
    expect(vistaDe(abrir, [form(4)])).toEqual({ tipo: 'abrir', motivo: 'Responder en Colmena' })
  })

  it('opciones y formulario mezclados → abrir', () => {
    expect(vistaDe(abrir, [op('a', ['1']), form(2)])).toEqual({ tipo: 'abrir', motivo: 'Responder en Colmena' })
  })

  it('dos formularios → abrir', () => {
    expect(vistaDe(abrir, [form(1), form(2)])).toEqual({ tipo: 'abrir', motivo: 'Responder en Colmena' })
  })

  it('un permiso que no se puede permitir queda intacto', () => {
    const permiso: FormaRespuesta = { tipo: 'permiso', titulo: 'Bash', detalle: 'rm', puedePermitir: false, via: 'dialogo' }
    expect(vistaDe(permiso, [])).toEqual(permiso)
  })
})

describe('respuestaPasos', () => {
  it('arma el mismo mensaje que el paso a paso del chat: una línea por pregunta', () => {
    const bloques = [op('¿Base?', ['main', 'develop']), op('¿Tests?', ['Sí', 'No']), op('¿Nombre?', ['x'])]
    expect(respuestaPasos(bloques, [1, 0, '  rama   nueva '])).toBe('2. develop\n1. Sí\nrama nueva')
  })

  it('incompleta → vacío', () => {
    expect(respuestaPasos([op('a', ['1']), op('b', ['2'])], [0])).toBe('')
  })
})

it('MAX_TARJETAS es 3', () => {
  expect(MAX_TARJETAS).toBe(3)
})
