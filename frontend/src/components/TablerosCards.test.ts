// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia
})

import KanbanCard from './KanbanCard.vue'
import TimelineCard from './TimelineCard.vue'
import GraficoCard from './GraficoCard.vue'
import SegmentsView from './SegmentsView.vue'
import { parseSegments } from '../lib/segments'
import type { Kanban } from '../lib/kanban'
import type { Timeline } from '../lib/timeline'
import type { Grafico } from '../lib/grafico'

const kanban: Kanban = {
  titulo: 'Tanda de bloques',
  columnas: [
    { nombre: 'Hecho', tarjetas: [{ texto: 'Parser', detalle: 'con tests' }, { texto: 'Límites' }] },
    { nombre: 'Falta', tarjetas: [] },
  ],
}

const timeline: Timeline = {
  titulo: 'Lanzamiento',
  hitos: [
    { fecha: '2 dic', texto: 'Diseño', estado: 'hecho' },
    { texto: 'Prueba en el celu', estado: 'en_curso', detalle: 'iPhone' },
    { texto: 'Publicar', estado: 'pendiente' },
  ],
}

const barras: Grafico = { tipo: 'barras', titulo: 'Carga', unidad: 'ms', etiquetas: ['lun', 'mar'], series: [{ nombre: 'Antes', valores: [120, 80] }, { nombre: 'Después', valores: [60, 40] }] }

describe('KanbanCard', () => {
  it('muestra columnas con su cuenta, tarjetas, detalle y la columna vacía', () => {
    const w = mount(KanbanCard, { props: { data: kanban } })
    const cols = w.findAll('.col')
    expect(cols).toHaveLength(2)
    expect(cols[0].find('.col-nombre').text()).toBe('Hecho')
    expect(cols[0].find('.col-cuenta').text()).toBe('2')
    expect(cols[0].text()).toContain('con tests')
    expect(cols[1].find('.vacia').exists()).toBe(true)
    expect(w.text()).toContain('Tanda de bloques')
  })
  it('el carril de columnas se puede recorrer con el teclado', () => {
    const w = mount(KanbanCard, { props: { data: kanban } })
    const carril = w.find('.cols')
    // El foco de teclado solo se pide si hay desborde horizontal (ver KanbanCard.desborde.test.ts).
    expect(carril.attributes('tabindex')).toBeUndefined()
    expect(carril.attributes('role')).toBe('region')
    expect(carril.attributes('aria-label')).toBeTruthy()
  })
  it('no interpreta HTML de los datos', () => {
    const w = mount(KanbanCard, { props: { data: { columnas: [{ nombre: '<b>x</b>', tarjetas: [{ texto: '<img src=x onerror=alert(1)>' }] }] } } })
    expect(w.find('img').exists()).toBe(false)
    expect(w.text()).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('TimelineCard', () => {
  it('muestra hitos en orden con fecha, estado accesible y avance', () => {
    const w = mount(TimelineCard, { props: { data: timeline } })
    const hitos = w.findAll('.hito')
    expect(hitos.map((h) => h.attributes('data-estado'))).toEqual(['hecho', 'en_curso', 'pendiente'])
    expect(hitos[0].find('.fecha').text()).toBe('2 dic')
    expect(hitos[1].find('.sr').text()).toBe('En curso')
    expect(hitos[1].text()).toContain('iPhone')
    expect(w.find('.cuenta').text()).toBe('1/3')
  })
})

describe('GraficoCard', () => {
  it('barras: un rect por valor, leyenda con dos series y tabla con los datos', () => {
    const w = mount(GraficoCard, { props: { data: barras } })
    expect(w.findAll('svg .barra')).toHaveLength(4)
    expect(w.findAll('.leyenda li')).toHaveLength(2)
    const celdas = w.findAll('table td').map((c) => c.text())
    expect(celdas).toEqual(['120', '60', '80', '40'])
    expect(w.find('table caption').text()).toContain('Carga')
    expect(w.find('svg').attributes('role')).toBe('img')
    expect(w.find('svg').attributes('aria-label')).toContain('Carga')
  })
  it('líneas: una polilínea por serie', () => {
    const w = mount(GraficoCard, { props: { data: { tipo: 'lineas', titulo: 'x', etiquetas: ['a', 'b', 'c'], series: [{ valores: [1, 2, 3] }] } } })
    expect(w.findAll('svg .linea')).toHaveLength(1)
    expect(w.find('.leyenda').exists()).toBe(false)
  })
  it('torta: una porción por etiqueta y leyenda con porcentaje', () => {
    const w = mount(GraficoCard, { props: { data: { tipo: 'torta', titulo: 'x', etiquetas: ['a', 'b'], series: [{ valores: [1, 3] }] } } })
    expect(w.findAll('svg .porcion')).toHaveLength(2)
    expect(w.find('.leyenda').text()).toContain('75')
  })
  it('torta con una sola porción con valor dibuja el círculo entero', () => {
    const w = mount(GraficoCard, { props: { data: { tipo: 'torta', titulo: 'x', etiquetas: ['a', 'b'], series: [{ valores: [5, 0] }] } } })
    expect(w.findAll('svg .porcion')).toHaveLength(1)
    expect(w.find('svg circle.porcion').exists()).toBe(true)
  })
})

describe('SegmentsView con los bloques nuevos', () => {
  it('dibuja las tres tarjetas', () => {
    const texto = [
      '```kanban\n{"columnas": [{"nombre": "Hecho", "tarjetas": [{"texto": "A"}]}]}\n```',
      '```timeline\n{"hitos": [{"texto": "A", "estado": "hecho"}]}\n```',
      '```grafico\n{"tipo": "barras", "titulo": "T", "etiquetas": ["a"], "series": [{"valores": [1]}]}\n```',
    ].join('\n')
    const w = mount(SegmentsView, { props: { segments: parseSegments(texto) } })
    expect(w.find('.kanban').exists()).toBe(true)
    expect(w.find('.timeline').exists()).toBe(true)
    expect(w.find('.grafico').exists()).toBe(true)
  })
  it('mientras se escribe dice qué está armando', () => {
    const w = mount(SegmentsView, { props: { segments: parseSegments('```grafico\n{"ti', true), streaming: true } })
    expect(w.text()).toContain('gráfico')
  })
})
