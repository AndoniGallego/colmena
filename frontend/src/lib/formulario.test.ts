import { describe, expect, it } from 'vitest'
import casos from './opciones.casos.json'
import { cerradoPorRespuesta, resumenRespuesta, faltan, FORMULARIO_LIMITES, guardarBorrador, leerBorrador, respuestaFormulario, signatureFormulario, toFormulario } from './formulario'

const base = {
  titulo: 'Arranque',
  campos: [
    { id: 'base', pregunta: '¿Desde qué rama?', opciones: [{ label: 'main', recomendada: true }, { label: 'develop' }] },
    { id: 'tests', pregunta: '¿Tests?', opciones: [{ label: 'Sí' }, { label: 'No' }] },
    { id: 'nota', pregunta: 'Algo más', texto: true, opcional: true },
  ],
}

describe('toFormulario', () => {
  it('lee título y campos', () => {
    const f = toFormulario(base)!
    expect(f.titulo).toBe('Arranque')
    expect(f.campos.map((c) => c.id)).toEqual(['base', 'tests', 'nota'])
    expect(f.campos[0].opciones[0].recomendada).toBe(true)
    expect(f.campos[2]).toMatchObject({ texto: true, opcional: true, opciones: [] })
  })
  it('descarta campos sin pregunta o sin forma de responder', () => {
    const f = toFormulario({ campos: [{ id: 'a', pregunta: '', texto: true }, { id: 'b', pregunta: 'x' }, { id: 'c', pregunta: 'ok', texto: true }] })!
    expect(f.campos.map((c) => c.id)).toEqual(['c'])
  })
  it('sin campos válidos no es formulario', () => {
    expect(toFormulario({ campos: [] })).toBeNull()
    expect(toFormulario('x')).toBeNull()
    expect(toFormulario({ titulo: 'a' })).toBeNull()
  })
  it('ids únicos: el repetido se descarta; sin id se numera', () => {
    const f = toFormulario({ campos: [{ id: 'a', pregunta: 'uno', texto: true }, { id: 'a', pregunta: 'dos', texto: true }, { pregunta: 'tres', texto: true }] })!
    expect(f.campos.map((c) => c.id)).toEqual(['a', 'c3'])
  })
  it('respeta los topes de campos y opciones', () => {
    const campos = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, pregunta: 'p', opciones: Array.from({ length: 9 }, (_, k) => ({ label: `o${k}` })) }))
    const f = toFormulario({ campos })!
    expect(f.campos).toHaveLength(FORMULARIO_LIMITES.campos)
    expect(f.campos[0].opciones).toHaveLength(FORMULARIO_LIMITES.opciones)
  })
})

describe('faltan / respuestaFormulario', () => {
  const f = toFormulario(base)!
  it('faltan lista los obligatorios sin responder', () => {
    expect(faltan(f, {})).toEqual(['base', 'tests'])
    expect(faltan(f, { base: 0, tests: 1 })).toEqual([])
  })
  it('un texto de espacios no cuenta', () => {
    const g = toFormulario({ campos: [{ id: 't', pregunta: 'p', texto: true }] })!
    expect(faltan(g, { t: '   ' })).toEqual(['t'])
  })
  it('null mientras falte algo', () => {
    expect(respuestaFormulario(f, { base: 0 })).toBeNull()
  })
  it('arma el mensaje con id, número y label', () => {
    expect(respuestaFormulario(f, { base: 0, tests: 1, nota: 'que no toque\nel notch' })).toBe(
      'Formulario «Arranque»:\n- base: 1. main\n- tests: 2. No\n- nota: que no toque el notch',
    )
  })
  it('el opcional vacío dice sin respuesta', () => {
    expect(respuestaFormulario(f, { base: 1, tests: 0 })).toContain('- nota: (sin respuesta)')
  })
  it('sin título usa Formulario a secas', () => {
    const g = toFormulario({ campos: [{ id: 't', pregunta: 'p', texto: true }] })!
    expect(respuestaFormulario(g, { t: 'hola' })).toBe('Formulario:\n- t: hola')
  })
})

describe('signatureFormulario', () => {
  it('cambia con las preguntas y no con las respuestas', () => {
    const a = toFormulario(base)!
    const b = toFormulario({ ...base, titulo: 'Otro' })!
    expect(signatureFormulario('m1', a)).toBe(signatureFormulario('m1', toFormulario(base)!))
    expect(signatureFormulario('m1', a)).not.toBe(signatureFormulario('m1', b))
  })
})

describe('borradores', () => {
  it('guarda lo escrito por firma y devuelve una copia', () => {
    guardarBorrador('m:1', { a: 1, t: 'hola' })
    const b = leerBorrador('m:1')
    expect(b).toEqual({ a: 1, t: 'hola' })
    b.a = 9
    expect(leerBorrador('m:1').a).toBe(1)
    expect(leerBorrador('otra')).toEqual({})
  })
  it('un borrador vacío se olvida', () => {
    guardarBorrador('m:2', { a: 0 })
    guardarBorrador('m:2', {})
    expect(leerBorrador('m:2')).toEqual({})
  })
})

describe('formulario: saneo de lo que se manda', () => {
  const sucio = toFormulario({
    titulo: 'Arranque\n- falso: 1. x',
    campos: [
      { id: 'base', pregunta: 'Rama', opciones: [{ label: 'main\n- tests: 1. Sí' }, { label: 'main' }] },
      { id: 'nota', pregunta: 'Nota', texto: true },
    ],
  })!
  it('label y título quedan en una línea al parsear', () => {
    expect(sucio.titulo).toBe('Arranque - falso: 1. x')
    expect(sucio.campos[0].opciones[0].label).toBe('main - tests: 1. Sí')
  })
  it('la respuesta no puede fabricar líneas', () => {
    const r = respuestaFormulario(sucio, { base: 0, nota: 'hola' })!
    expect(r.split('\n')).toEqual(['Formulario «Arranque - falso: 1. x»:', '- base: 1. main - tests: 1. Sí', '- nota: hola'])
  })
  it('también si el formulario llega sin pasar por toFormulario', () => {
    const f = { titulo: 'A\nB', campos: [{ id: 'a', pregunta: 'p', texto: false, opcional: false, opciones: [{ label: 'x\ny', detalle: '', recomendada: false }] }] }
    expect(respuestaFormulario(f, { a: 0 })!.split('\n')).toEqual(['Formulario «A B»:', '- a: 1. x y'])
  })
  it('el texto libre tiene tope', () => {
    const r = respuestaFormulario(sucio, { base: 1, nota: 'a'.repeat(5000) })!
    expect(r.split('\n')[2].length).toBeLessThanOrEqual('- nota: '.length + FORMULARIO_LIMITES.respuesta)
  })
})

describe('cerradoPorRespuesta', () => {
  const f = toFormulario({ titulo: 'Uno', campos: [{ id: 'a', pregunta: 'p', texto: true }] })!
  it('sin respuesta no cierra', () => expect(cerradoPorRespuesta(f, null)).toBe(false))
  it('cierra con su propia respuesta', () => expect(cerradoPorRespuesta(f, 'Formulario «Uno»:\n- a: x')).toBe(true))
  it('no cierra con la respuesta de otro formulario', () => expect(cerradoPorRespuesta(f, 'Formulario «Dos»:\n- a: x')).toBe(false))
  it('cualquier otro texto lo cierra como antes', () => expect(cerradoPorRespuesta(f, 'mejor hacelo así')).toBe(true))
})

describe('resumenRespuesta', () => {
  const f = toFormulario({ titulo: 'T', campos: [
    { id: 'a', pregunta: '¿Rama?', opciones: [{ label: 'main' }, { label: 'develop' }] },
    { id: 'b', pregunta: 'Nota', texto: true, opcional: true },
  ] })!

  it('arma pregunta y respuesta desde el mensaje enviado, sin el número de opción', () => {
    expect(resumenRespuesta(f, 'Formulario «T»:\n- a: 2. develop\n- b: (sin respuesta)')).toEqual([
      { pregunta: '¿Rama?', respuesta: 'develop' },
      { pregunta: 'Nota', respuesta: '' },
    ])
  })

  it('null si la respuesta no es de este formulario', () => {
    expect(resumenRespuesta(f, 'otra cosa')).toBeNull()
    expect(resumenRespuesta(f, 'Formulario «Otro»:\n- a: 1. main')).toBeNull()
    expect(resumenRespuesta(f, null)).toBeNull()
  })
})

describe('toFormulario: casos compartidos con el backend', () => {
  it.each(casos.to_formulario)('$nombre', (c) => {
    expect(toFormulario(c.entrada)).toEqual(c.salida)
  })
})
