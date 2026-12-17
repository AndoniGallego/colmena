import { describe, expect, it } from 'vitest'
import type { Agent } from '../api/types'
import type { NodoHija } from './arbolHijas'
import { pillConAbejas, abejasDeReina, abejasDeSubagentes, resumenAbejas, textoAbejas, tieneAbejas } from './abejas'

const ag = (pane: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: pane,
  kind: 'claude',
  status: 'idle',
  session_id: `s-${pane}`,
  title: pane,
  doing: '',
  pending: '',
  asks_user: false,
  last_activity: null,
  ...extra,
})
const nodo = (a: Agent, hijas: NodoHija[] = []): NodoHija => ({ agent: a, wsLabel: 'w', wsNumber: 1, tabId: `t-${a.pane_id}`, tabLabel: a.title, hijas })

describe('abejasDeReina: todo lo que se lanzó desde la reina, plano', () => {
  it('un subagente de fondo cuenta una sola vez aunque venga como tarea y como subagente', () => {
    const fondo = [1, 2, 3, 4].map((i) => ({ id: `t${i}`, tipo: 'agente' as const, texto: `abeja ${i}`, desde: 0 }))
    const abejas = abejasDeReina(ag('r', { fondo, subagentes_trabajando: 4 }), [])
    expect(resumenAbejas(abejas).trabajando).toBe(4)
  })

  it('las tareas de fondo que no son subagentes se suman aparte', () => {
    const fondo = [{ id: 'c', tipo: 'comando' as const, texto: 'tests', desde: 0 }, { id: 'a', tipo: 'agente' as const, texto: 'x', desde: 0 }]
    const abejas = abejasDeReina(ag('r', { fondo, subagentes_trabajando: 1 }), [])
    expect(resumenAbejas(abejas).trabajando).toBe(2)
  })

  it('sesiones a cualquier profundidad quedan planas, con el origen como detalle', () => {
    const nieta = ag('n', { title: 'docs del atajo', status: 'working' })
    const hija = ag('h', { title: 'estilos del notch', status: 'working' })
    const abejas = abejasDeReina(ag('r'), [nodo(hija, [nodo(nieta)])])
    expect(abejas.map((a) => a.nombre)).toEqual(['estilos del notch', 'docs del atajo'])
    expect(abejas.every((a) => a.tipo === 'sesion')).toBe(true)
    expect(abejas[0]!.origen).toBe('')
    expect(abejas[1]!.origen).toBe('La lanzó la abeja «estilos del notch»')
  })

  it('los trabajadores de fondo son abejas con su IA como chip', () => {
    const reina = ag('r', { trabajadores: [{ id: 't1', nombre: 'migración de avisos', ia: 'codex', estado: 'corriendo', inicio: 0, fin: null, tipo: 'obrera' }] })
    const [a] = abejasDeReina(reina, [])
    expect(a).toMatchObject({ tipo: 'fondo', nombre: 'migración de avisos', ia: 'Codex', estado: 'trabajando' })
  })

  it('un trabajador que terminó volvió', () => {
    const reina = ag('r', { trabajadores: [{ id: 't1', nombre: 'x', ia: 'cursor', estado: 'ok', inicio: 0, fin: 5, tipo: 'obrera' }] })
    expect(abejasDeReina(reina, [])[0]!.estado).toBe('volvio')
  })

  it('las tareas de fondo del transcript y los subagentes también son abejas', () => {
    const reina = ag('r', { fondo: [{ id: 'f1', tipo: 'agente', texto: 'revisa el diff', desde: 0 }], subagentes_trabajando: 2 })
    const abejas = abejasDeReina(reina, [])
    expect(abejas.map((a) => [a.tipo, a.estado])).toEqual([['fondo', 'trabajando'], ['subagentes', 'trabajando']])
    expect(abejas[1]!.cantidad).toBe(1) // el de fondo ya está arriba con su nombre
  })

  it('las abejas de una abeja cuentan para la reina, con su origen', () => {
    const hija = ag('h', { title: 'tests', trabajadores: [{ id: 't', nombre: 'parser', ia: 'gemini', estado: 'corriendo', inicio: 0, fin: null, tipo: 'obrera' }] })
    const abejas = abejasDeReina(ag('r'), [nodo(hija)])
    expect(abejas[1]).toMatchObject({ nombre: 'parser', origen: 'La lanzó la abeja «tests»' })
  })

  it('estado de una sesión abeja: te necesita, volvió (estado limpio) o quieta', () => {
    const abejas = abejasDeReina(ag('r'), [
      nodo(ag('a', { asks_user: true })),
      nodo(ag('b', { estado: { hizo: 'listo' } })),
      nodo(ag('c', { estado: { hizo: 'listo', falta: 'probar en el celu' } })),
      nodo(ag('d')),
    ])
    expect(abejas.map((a) => a.estado)).toEqual(['necesita', 'volvio', 'volvio', 'quieta'])
  })
})

describe('resumen y texto de la línea', () => {
  it('cuenta las que trabajan, las que te necesitan y las que volvieron', () => {
    const abejas = abejasDeReina(ag('r', { subagentes_trabajando: 2 }), [nodo(ag('a', { status: 'working' })), nodo(ag('b', { estado: { hizo: 'x' } }))])
    expect(resumenAbejas(abejas)).toEqual({ total: 4, trabajando: 3, necesitan: 0, volvieron: 1 })
    expect(textoAbejas(abejas)).toBe('3 abejas trabajando · 1 terminó')
  })

  it('te necesita gana en el texto', () => {
    const abejas = abejasDeReina(ag('r'), [nodo(ag('a', { status: 'blocked' })), nodo(ag('b', { status: 'working' }))])
    expect(textoAbejas(abejas)).toBe('1 abeja te necesita · 1 trabajando')
  })

  it('todas volvieron', () => {
    const abejas = abejasDeReina(ag('r'), [nodo(ag('a', { estado: { hizo: 'x' } })), nodo(ag('b', { estado: { hizo: 'y' } }))])
    expect(textoAbejas(abejas)).toBe('Terminaron las 2 abejas')
  })
})

describe('abejasDeSubagentes: adentro del chat', () => {
  it('cada subagente es una abeja con su modelo como chip y su paso', () => {
    const abejas = abejasDeSubagentes([
      { id: 'x', descripcion: 'tests del parser', tipo: 'general', modelo: 'haiku', estado: 'trabajando', inicio: '', segundos: 30, paso: 'escribe casos', tokens: null },
      { id: 'y', descripcion: 'docs', tipo: 'general', modelo: '', estado: 'termino', inicio: '', segundos: 90, paso: 'listo', tokens: null },
    ])
    expect(abejas.map((a) => [a.nombre, a.estado, a.ia, a.paso])).toEqual([
      ['tests del parser', 'trabajando', 'haiku', 'escribe casos'],
      ['docs', 'volvio', '', 'listo'],
    ])
  })
})

describe('tieneAbejas: cuándo la sesión es reina con abejas', () => {
  it('sin nada lanzado no; con una sesión, un trabajador, una tarea o subagentes sí', () => {
    expect(tieneAbejas(ag('r'), [])).toBe(false)
    expect(tieneAbejas(ag('r'), [nodo(ag('a'))])).toBe(true)
    expect(tieneAbejas(ag('r', { subagentes_trabajando: 1 }), [])).toBe(true)
    expect(tieneAbejas(ag('r', { fondo: [{ id: 'f', tipo: 'comando', texto: 'tests', desde: 0 }] }), [])).toBe(true)
    expect(tieneAbejas(ag('r', { trabajadores: [{ id: 't', nombre: 'x', ia: 'codex', estado: 'ok', inicio: 0, fin: 1, tipo: 'obrera' }] }), [])).toBe(true)
  })
})

describe('una abeja de fondo que falló', () => {
  it('se ve en rojo pero vuelve: no dice «te necesita», porque la reina no avisa por eso', () => {
    const r = ag('r', { trabajadores: [{ id: 't', nombre: 'x', ia: 'codex', estado: 'error', inicio: 0, fin: 1, tipo: 'obrera' }] })
    const abejas = abejasDeReina(r, [])
    expect(abejas[0]!.estado).toBe('fallo')
    expect(resumenAbejas(abejas)).toEqual({ total: 1, trabajando: 0, necesitan: 0, volvieron: 1 })
  })
})

describe('si fallan todas', () => {
  it('la línea no dice que volvieron bien', () => {
    const r = ag('r', { trabajadores: [{ id: 't', nombre: 'x', ia: 'codex', estado: 'error', inicio: 0, fin: 1, tipo: 'obrera' }] })
    expect(textoAbejas(abejasDeReina(r, []))).not.toMatch(/[Vv]olvi/)
  })
})

describe('pillConAbejas: la reina quieta con una abeja que te necesita', () => {
  const necesita = { id: 'p:1', tipo: 'sesion', nombre: 'x', estado: 'necesita', paso: '', ia: '', origen: '', cantidad: 1 } as const
  it('dice que una abeja te necesita en vez de «Quieta»', () => {
    expect(pillConAbejas({ status: 'quieta' }, [necesita])).toEqual({ status: 'necesita', label: '1 abeja te necesita' })
  })
  it('sin abejas que te necesiten no toca el pill', () => {
    expect(pillConAbejas({ status: 'quieta' }, [{ ...necesita, estado: 'trabajando' }])).toEqual({ status: 'quieta' })
    expect(pillConAbejas({ status: 'quieta' }, undefined)).toEqual({ status: 'quieta' })
  })
  it('si la reina ya te necesita, queda como está', () => {
    expect(pillConAbejas({ status: 'necesita' }, [necesita])).toEqual({ status: 'necesita' })
  })
})
