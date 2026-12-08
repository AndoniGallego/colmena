import { describe, expect, it } from 'vitest'
import { toKanban, KANBAN_LIMITES } from './kanban'
import { toTimeline, TIMELINE_LIMITES } from './timeline'
import { toGrafico, GRAFICO_LIMITES, escala } from './grafico'
import { parseSegments } from './segments'
import { plainPreview } from './preview'

const tarjetas = (n: number) => Array.from({ length: n }, (_, i) => ({ texto: `t${i}` }))

describe('toKanban', () => {
  it('acepta columnas con tarjetas y detalle', () => {
    const k = toKanban({ titulo: 'Tanda', columnas: [{ nombre: 'Hecho', tarjetas: [{ texto: 'Parser', detalle: 'con tests' }] }, { nombre: 'Falta', tarjetas: [] }] })
    expect(k).toEqual({ titulo: 'Tanda', columnas: [{ nombre: 'Hecho', tarjetas: [{ texto: 'Parser', detalle: 'con tests' }] }, { nombre: 'Falta', tarjetas: [] }] })
  })
  it('título opcional y textos largos recortados', () => {
    const k = toKanban({ columnas: [{ nombre: 'x'.repeat(200), tarjetas: [{ texto: 'y'.repeat(500) }] }] })
    expect(k?.titulo).toBeUndefined()
    expect(k!.columnas[0].nombre.length).toBeLessThanOrEqual(KANBAN_LIMITES.nombre)
    expect(k!.columnas[0].tarjetas[0].texto.length).toBeLessThanOrEqual(KANBAN_LIMITES.texto)
  })
  it('rechaza estructura inválida', () => {
    expect(toKanban(null)).toBeNull()
    expect(toKanban({ columnas: [] })).toBeNull()
    expect(toKanban({ columnas: [{ nombre: '', tarjetas: [] }] })).toBeNull()
    expect(toKanban({ columnas: [{ nombre: 'A', tarjetas: [{ texto: '' }] }] })).toBeNull()
    expect(toKanban({ columnas: [{ nombre: 'A', tarjetas: [{ texto: 3 }] }] })).toBeNull()
    expect(toKanban({ columnas: [{ nombre: 'A', tarjetas: 'no' }] })).toBeNull()
    expect(toKanban({ titulo: 5, columnas: [{ nombre: 'A', tarjetas: [] }] })).toBeNull()
  })
  it('rechaza pasarse de las cantidades', () => {
    const col = (n: number) => ({ nombre: 'A', tarjetas: tarjetas(n) })
    expect(toKanban({ columnas: [col(KANBAN_LIMITES.tarjetas)] })).not.toBeNull()
    expect(toKanban({ columnas: [col(KANBAN_LIMITES.tarjetas + 1)] })).toBeNull()
    expect(toKanban({ columnas: Array.from({ length: KANBAN_LIMITES.columnas + 1 }, () => col(0)) })).toBeNull()
  })
})

describe('toTimeline', () => {
  it('acepta hitos con fecha, estado y detalle; estado por defecto pendiente', () => {
    const t = toTimeline({ titulo: 'Lanzamiento', hitos: [{ fecha: '2 dic', texto: 'Diseño', estado: 'hecho' }, { texto: 'Prueba', estado: 'en_curso', detalle: 'en el celu' }, { texto: 'Publicar' }] })
    expect(t).toEqual({ titulo: 'Lanzamiento', hitos: [{ fecha: '2 dic', texto: 'Diseño', estado: 'hecho' }, { texto: 'Prueba', estado: 'en_curso', detalle: 'en el celu' }, { texto: 'Publicar', estado: 'pendiente' }] })
  })
  it('normaliza "en curso" y mayúsculas', () => {
    expect(toTimeline({ hitos: [{ texto: 'a', estado: 'En curso' }] })?.hitos[0].estado).toBe('en_curso')
  })
  it('rechaza estado desconocido, hitos vacíos o de más', () => {
    expect(toTimeline({ hitos: [{ texto: 'a', estado: 'casi' }] })).toBeNull()
    expect(toTimeline({ hitos: [] })).toBeNull()
    expect(toTimeline({ hitos: [{ fecha: 'hoy' }] })).toBeNull()
    expect(toTimeline({ hitos: Array.from({ length: TIMELINE_LIMITES.hitos + 1 }, () => ({ texto: 'a' })) })).toBeNull()
  })
})

describe('toGrafico', () => {
  const barras = { tipo: 'barras', titulo: 'Tiempo de carga', unidad: 'ms', etiquetas: ['lun', 'mar'], series: [{ nombre: 'Antes', valores: [120, 80] }, { nombre: 'Después', valores: [60, 40] }] }
  it('acepta barras con dos series', () => {
    expect(toGrafico(barras)).toEqual(barras)
  })
  it('acepta líneas y torta', () => {
    expect(toGrafico({ tipo: 'lineas', titulo: 'x', etiquetas: ['a', 'b', 'c'], series: [{ valores: [1, 2, 3] }] })?.tipo).toBe('lineas')
    expect(toGrafico({ tipo: 'torta', titulo: 'x', etiquetas: ['a', 'b'], series: [{ valores: [1, 3] }] })?.tipo).toBe('torta')
  })
  it('rechaza tipo desconocido, largos distintos, valores no numéricos o negativos', () => {
    expect(toGrafico({ ...barras, tipo: 'radar' })).toBeNull()
    expect(toGrafico({ ...barras, titulo: '' })).toBeNull()
    expect(toGrafico({ ...barras, series: [{ nombre: 'A', valores: [1] }] })).toBeNull()
    expect(toGrafico({ ...barras, series: [{ nombre: 'A', valores: [1, '2'] }] })).toBeNull()
    expect(toGrafico({ ...barras, series: [{ nombre: 'A', valores: [1, -2] }] })).toBeNull()
    expect(toGrafico({ ...barras, series: [{ nombre: 'A', valores: [1, Infinity] }] })).toBeNull()
    expect(toGrafico({ ...barras, series: [] })).toBeNull()
  })
  it('rechaza pasarse de etiquetas o series', () => {
    const muchas = Array.from({ length: GRAFICO_LIMITES.etiquetas + 1 }, (_, i) => `e${i}`)
    expect(toGrafico({ ...barras, etiquetas: muchas, series: [{ valores: muchas.map(() => 1) }] })).toBeNull()
    expect(toGrafico({ ...barras, series: Array.from({ length: GRAFICO_LIMITES.series + 1 }, () => ({ valores: [1, 2] })) })).toBeNull()
  })
  it('torta: una sola serie, hasta 6 porciones y suma positiva', () => {
    expect(toGrafico({ tipo: 'torta', titulo: 'x', etiquetas: ['a', 'b'], series: [{ valores: [1, 1] }, { valores: [1, 1] }] })).toBeNull()
    expect(toGrafico({ tipo: 'torta', titulo: 'x', etiquetas: ['a', 'b'], series: [{ valores: [0, 0] }] })).toBeNull()
    const siete = Array.from({ length: GRAFICO_LIMITES.porciones + 1 }, (_, i) => `e${i}`)
    expect(toGrafico({ tipo: 'torta', titulo: 'x', etiquetas: siete, series: [{ valores: siete.map(() => 1) }] })).toBeNull()
  })
  it('líneas necesita al menos dos puntos', () => {
    expect(toGrafico({ tipo: 'lineas', titulo: 'x', etiquetas: ['a'], series: [{ valores: [1] }] })).toBeNull()
  })
  it('escala redondea el máximo hacia arriba', () => {
    expect(escala(0)).toBe(1)
    expect(escala(87)).toBe(100)
    expect(escala(120)).toBe(150)
    expect(escala(510)).toBe(600)
    expect(escala(4.2)).toBe(5)
  })
})

describe('parseSegments con los bloques nuevos', () => {
  it('dibuja kanban, timeline y gráfico', () => {
    const t = [
      'Hola',
      '```kanban\n{"columnas": [{"nombre": "Hecho", "tarjetas": [{"texto": "A"}]}]}\n```',
      '```timeline\n{"hitos": [{"texto": "A", "estado": "hecho"}]}\n```',
      '```grafico\n{"tipo": "barras", "titulo": "T", "etiquetas": ["a"], "series": [{"valores": [1]}]}\n```',
    ].join('\n')
    expect(parseSegments(t).map((s) => s.type)).toEqual(['md', 'kanban', 'timeline', 'grafico'])
  })
  it('si el JSON no vale queda como código', () => {
    const s = parseSegments('```grafico\n{"tipo": "radar"}\n```')
    expect(s).toHaveLength(1)
    expect(s[0].type).toBe('md')
  })
  it('mientras se escribe muestra el armando', () => {
    expect(parseSegments('```kanban\n{"colu', true)).toEqual([{ type: 'pending', kind: 'kanban' }])
  })
})

describe('plainPreview con los bloques nuevos', () => {
  it('no muestra el JSON', () => {
    const p = plainPreview('```grafico\n{"tipo": "barras", "titulo": "Carga", "etiquetas": ["a"], "series": [{"valores": [1]}]}\n```')
    expect(p).not.toContain('{')
    expect(p).toContain('Carga')
  })
})
