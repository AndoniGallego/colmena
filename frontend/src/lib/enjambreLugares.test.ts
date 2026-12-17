import { describe, expect, it } from 'vitest'
import type { SesionNotch } from './notchCeldas'
import {
  LUGARES,
  abejasDelEnjambre,
  asignarLugares,
} from './enjambreLugares'

const NOW = Date.parse('2026-12-15T18:00:00Z')
const hace = (min: number) => new Date(NOW - min * 60_000).toISOString()

function ses(pane: string, over: Partial<SesionNotch> = {}): SesionNotch {
  return {
    pane_id: pane,
    session_id: 's-' + pane,
    titulo: pane,
    donde: pane,
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado: 'tranquila',
    motivo: null,
    preguntas: 0,
    desdeMs: null,
    linea: '',
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: hace(30),
    hue: 0,
    traba: false,
    ...over,
  }
}

describe('asignarLugares', () => {
  // Con 7 trabajando que se turnan la actividad más reciente, el enjambre no tiene que ir y venir en el borde.
  it('histéresis: la de afuera no desplaza por un empate o un turno de actividad', () => {
    const t = (seg: number) => new Date(NOW - seg * 1000).toISOString()
    const trab = (p: string, seg: number) => ses(p, { estado: 'trabajando', last_activity: t(seg) })
    let a = asignarLugares([], [trab('x', 1), trab('y', 2), trab('a', 10), trab('b', 20), trab('c', 30), trab('e', 50), trab('f', 60)])
    expect(a).not.toContain('f')
    // Se turnan: f pasa a ser más reciente que e por pocos segundos, después e, después f otra vez.
    for (const [ef, ff] of [[50, 45], [40, 44], [30, 25], [20, 12]]) {
      a = asignarLugares(a, [trab('x', 1), trab('y', 2), trab('a', 5), trab('b', 6), trab('c', 7), trab('e', ef), trab('f', ff)])
      expect(a).toEqual(['x', 'y', 'a', 'b', 'c', 'e'])
    }
    // Con un margen claro (más de un minuto más reciente), entra.
    a = asignarLugares(a, [trab('x', 1), trab('y', 2), trab('a', 5), trab('b', 6), trab('c', 7), trab('e', 200), trab('f', 1)])
    expect(a).toEqual(['x', 'y', 'a', 'b', 'c', 'f'])
  })

  it('histéresis: una que espera entra siempre, sin margen', () => {
    const t = (seg: number) => new Date(NOW - seg * 1000).toISOString()
    const trab = (p: string, seg: number) => ses(p, { estado: 'trabajando', last_activity: t(seg) })
    const a = asignarLugares([], [trab('x', 0), trab('y', 0), trab('a', 1), trab('b', 2), trab('c', 3), trab('e', 5), trab('f', 6)])
    const b = asignarLugares(a, [trab('x', 0), trab('y', 0), trab('a', 1), trab('b', 2), trab('c', 3), trab('e', 5), ses('f', { estado: 'te-toca', desdeMs: 1, last_activity: t(600) })])
    expect(b).toContain('f')
    expect(b).not.toContain('e')
  })

  it('con 9 sesiones devuelve las 6 celdas del panal (el centro es el núcleo del logo)', () => {
    const s = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((p, i) => ses(p, { last_activity: hace(i) }))
    const r = asignarLugares([], s)
    expect(LUGARES).toBe(6)
    expect(r).toHaveLength(6)
    expect(r.filter(Boolean)).toHaveLength(6)
  })

  it('la que entra ocupa el lugar de la que salió', () => {
    const s = ['a', 'b', 'd', 'e', 'f', 'h'].map((p) => ses(p))
    expect(asignarLugares(['a', 'b', 'c', 'd', 'e', 'f'], s)).toEqual(['a', 'b', 'h', 'd', 'e', 'f'])
  })

  it('no reordena por actividad', () => {
    const antes = [ses('a', { last_activity: hace(1) }), ses('b', { last_activity: hace(2) }), ses('c', { last_activity: hace(3) })]
    const r1 = asignarLugares([], antes)
    expect(r1).toEqual(['a', 'b', 'c', null, null, null])
    const despues = [ses('a', { last_activity: hace(3) }), ses('b', { last_activity: hace(2) }), ses('c', { last_activity: hace(1) })]
    expect(asignarLugares(r1, despues)).toEqual(['a', 'b', 'c', null, null, null])
  })

  // Decisión 1 de Ando: la que espera entra siempre, aunque no esté entre las 6 más recientes.
  it('una te toca vieja entra y desplaza a la menos reciente que no espera', () => {
    const s = [
      ...['a', 'b', 'c', 'd', 'e', 'g'].map((p, i) => ses(p, { estado: 'trabajando', last_activity: hace(i + 1) })),
      ses('t', { estado: 'te-toca', desdeMs: 1000, last_activity: hace(600) }),
    ]
    const r = asignarLugares(['a', 'b', 'c', 'd', 'e', 'g'], s)
    expect(r).toContain('t')
    expect(r).not.toContain('g')
    expect(r).toEqual(['a', 'b', 'c', 'd', 'e', 't'])
  })
})

describe('abejasDelEnjambre', () => {
  it('con 2 sesiones hay 2 abejas', () => {
    const s = [ses('a'), ses('b')]
    const r = asignarLugares([], s)
    expect(abejasDelEnjambre(r, s).map((x) => x.lugar)).toEqual([0, 1])
  })

  it('respeta los huecos: la abeja lleva su lugar, no su índice', () => {
    const s = [ses('a'), ses('c')]
    const ab = abejasDelEnjambre(['a', null, 'c', null, null], s)
    expect(ab.map((x) => [x.lugar, x.pane_id])).toEqual([
      [0, 'a'],
      [2, 'c'],
    ])
  })

  it('marca urgente solo a la te toca trabada', () => {
    const s = [ses('a', { estado: 'te-toca', desdeMs: 1, traba: true }), ses('b', { estado: 'te-toca', desdeMs: 2 }), ses('c', { estado: 'te-toca', desdeMs: 3 })]
    const ab = abejasDelEnjambre(['a', 'b', 'c', null, null], s)
    expect(ab.map((x) => x.urgente)).toEqual([true, false, false])
  })
})
