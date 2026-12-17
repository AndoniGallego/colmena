// @vitest-environment jsdom
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '../api/types'
import type { NodoHija } from '../lib/arbolHijas'

const orden = vi.hoisted(() => ({ desplegadas: null as unknown as { value: string[] } }))
vi.mock('../state/ordenTablero', async () => {
  const { ref } = await import('vue')
  orden.desplegadas = ref<string[]>([])
  return { desplegadasGuardado: orden.desplegadas, alternarDesplegada: vi.fn(async () => {}) }
})
vi.mock('../state/session', () => ({ openSessionChat: vi.fn() }))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render(this: { name: string }) { return h('i', { class: 'icon', 'data-name': this.name }) } } }))

import AbejasLinea from './AbejasLinea.vue'
import { alternarDesplegada } from '../state/ordenTablero'
import { openSessionChat } from '../state/session'
import { openClose } from '../state/cerrar'

const agente = (id: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: `w1:${id}`, kind: 'claude', status: 'idle', session_id: `s-${id}`, title: `Abeja ${id}`, doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const nodo = (a: Agent, hijas: NodoHija[] = []): NodoHija => ({ agent: a, wsLabel: 'Copia', wsNumber: 1, tabId: `t:${a.pane_id}`, tabLabel: '', hijas })
const reina = agente('m', { title: 'Reina' })
const vivas: ReadonlySet<string> = new Set(['s-m'])
const montar = (nodos: NodoHija[], r: Agent = reina) => mount(AbejasLinea, { props: { reina: r, nodos, clave: 's-m', vivas } })

const arbol = [
  nodo(agente('h1', { status: 'working', doing: 'Corre tests' }), [nodo(agente('n1', { status: 'working' }))]),
  nodo(agente('h2', { estado: { hizo: 'Listo' } })),
]

describe('AbejasLinea: las abejas planas bajo la reina', () => {
  beforeEach(() => {
    orden.desplegadas.value = []
    vi.mocked(alternarDesplegada).mockClear()
  })

  it('sin abejas no muestra nada', () => {
    expect(montar([]).find('.abejas').exists()).toBe(false)
  })

  it('la línea cuenta las abejas y lleva un punto por cada una que trabaja', () => {
    const w = montar(arbol)
    expect(w.get('.linea .txt').text()).toBe('2 abejas trabajando · 1 terminó')
    expect(w.findAll('.linea .lugar:not(.fuera)')).toHaveLength(2)
    expect(w.find('[data-name="chevron"]').exists()).toBe(true)
    expect(w.text()).not.toMatch(/ayudante|[Hh]ija|[Nn]ieta/)
  })

  it('los trabajadores de fondo y los subagentes de la reina también son abejas', () => {
    const r = agente('m', { subagentes_trabajando: 1, trabajadores: [{ id: 't', nombre: 'parser', ia: 'codex', estado: 'corriendo', inicio: 0, fin: null, tipo: 'obrera' }] })
    expect(montar([], r).get('.linea .txt').text()).toBe('2 abejas trabajando')
  })

  it('si una te necesita, la línea lo dice primero y se marca', () => {
    const w = montar([nodo(agente('h1', { status: 'blocked' })), nodo(agente('h2', { status: 'working' }))])
    expect(w.get('.linea .txt').text()).toBe('1 abeja te necesita · 1 trabajando')
    expect(w.get('.linea').attributes('data-f')).toBe('necesita')
  })

  it('arranca plegada, controla su lista y alterna con las claves vivas', async () => {
    const w = montar(arbol)
    const btn = w.get('button.linea')
    const lista = w.get('.plana')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(btn.attributes('aria-controls')).toBe(lista.attributes('id'))
    expect(lista.attributes('inert')).toBeDefined()
    await btn.trigger('click')
    expect(alternarDesplegada).toHaveBeenCalledWith('s-m', vivas)
  })

  it('desplegada muestra todas las abejas planas, sin árbol, con el origen como detalle', () => {
    orden.desplegadas.value = ['s-m']
    const w = montar(arbol)
    const filas = w.findAll('.plana .reng')
    expect(filas).toHaveLength(3)
    expect(w.findAll('.abejas .abejas')).toHaveLength(0)
    expect(filas[1]!.get('.origen').text()).toBe('La lanzó la abeja «Abeja h1»')
    expect(filas[0]!.get('.det').text()).toBe('sesión')
  })

  it('tocar una sesión abeja abre su chat; la que volvió se puede cerrar', async () => {
    orden.desplegadas.value = ['s-m']
    const w = montar(arbol)
    await w.findAll('.plana .reng-cuerpo')[0]!.trigger('click')
    expect(openSessionChat).toHaveBeenCalledWith('s-h1')
    await w.get('.plana .cerrar').trigger('click')
    expect(openClose).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'tab', targetId: 't:w1:h2' }))
  })
})
