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

import AyudantesLinea from './AyudantesLinea.vue'
import { alternarDesplegada } from '../state/ordenTablero'

const agente = (id: string, extra: Partial<Agent> = {}): Agent => ({
  pane_id: `w1:${id}`, kind: 'claude', status: 'idle', session_id: `s-${id}`, title: `Hija ${id}`, doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const nodo = (a: Agent, hijas: NodoHija[] = []): NodoHija => ({ agent: a, wsLabel: 'Copia', wsNumber: 1, tabId: `w1:${a.pane_id}`, tabLabel: '', hijas })

const nieta = nodo(agente('n1', { status: 'working' }))
const conPregunta = [
  nodo(agente('h1', { asks_user: true, pending: '¿Sigo?' })),
  nodo(agente('h2', { status: 'working', doing: 'Corre tests' }), [nieta]),
  nodo(agente('h3', { status: 'done' })),
]
const vivas: ReadonlySet<string> = new Set(['s-m'])
const montar = (nodos: NodoHija[], extra: Record<string, unknown> = {}) =>
  mount(AyudantesLinea, { props: { nodos, clave: 's-m', vivas, ...extra } })

describe('AyudantesLinea', () => {
  beforeEach(() => {
    orden.desplegadas.value = []
    vi.mocked(alternarDesplegada).mockClear()
  })

  it('cuenta todas las descendientes y las que preguntan', () => {
    expect(montar(conPregunta).get('.ayudantes-linea').text()).toBe('4 ayudantes · 1 te pregunta')
  })
  it('sin preguntas muestra las que terminaron', () => {
    const w = montar([nodo(agente('h1', { status: 'working' })), nodo(agente('h2', { status: 'done' }))])
    expect(w.get('.ayudantes-linea').text()).toBe('2 ayudantes · 1 terminó')
  })
  it('singular sin más partes', () => {
    expect(montar([nodo(agente('h1', { status: 'working' }))]).get('.ayudantes-linea').text()).toBe('1 ayudante')
  })

  it('se pinta de ámbar solo si alguna pregunta, sin cambiar su contenido', () => {
    const con = montar(conPregunta).get('.ayudantes-linea')
    const sin = montar([nodo(agente('h1', { status: 'working' }))]).get('.ayudantes-linea')
    expect(con.classes()).toContain('pregunta')
    expect(sin.classes()).not.toContain('pregunta')
    const forma = (el: Element) => [...el.children].map((c) => `${c.tagName}.${c.className}`)
    expect(forma(con.element)).toEqual(forma(sin.element))
    expect(con.find('[data-name="chevron"]').exists()).toBe(true)
  })

  it('arranca plegada y controla su cuerpo', () => {
    const w = montar(conPregunta)
    const btn = w.get('button.ayudantes-linea')
    const cuerpo = w.get('.ayudantes-cuerpo')
    expect(btn.attributes('type')).toBe('button')
    expect(btn.attributes('aria-expanded')).toBe('false')
    expect(btn.attributes('aria-controls')).toBe(cuerpo.attributes('id'))
    expect(cuerpo.attributes('id')).toBeTruthy()
    expect(cuerpo.classes()).not.toContain('abierto')
    expect(cuerpo.attributes('inert')).toBeDefined()
    expect(cuerpo.attributes('aria-hidden')).toBe('true')
    expect(w.get('.ayudantes').attributes('data-nivel')).toBe('1')
  })

  it('tocar la línea alterna la madre con las claves vivas', async () => {
    await montar(conPregunta).get('.ayudantes-linea').trigger('click')
    expect(alternarDesplegada).toHaveBeenCalledWith('s-m', vivas)
  })

  it('desplegada muestra cada hija con su posición', () => {
    orden.desplegadas.value = ['s-m']
    const w = montar(conPregunta)
    expect(w.get('.ayudantes-linea').attributes('aria-expanded')).toBe('true')
    const cuerpo = w.get('.ayudantes-cuerpo')
    expect(cuerpo.classes()).toContain('abierto')
    expect(cuerpo.attributes('inert')).toBeUndefined()
    const hijas = [...cuerpo.get('.ayudantes-lista').element.children] as HTMLElement[]
    expect(hijas.every((x) => x.classList.contains('hija'))).toBe(true)
    expect(hijas.map((x) => x.style.getPropertyValue('--i'))).toEqual(['0', '1', '2'])
  })

  it('la hija con nieta pinta su propia línea un nivel más adentro', () => {
    const w = montar(conPregunta)
    const sub = w.findAll('.ayudantes[data-nivel="2"]')
    expect(sub).toHaveLength(1)
    expect(sub[0]!.get('.ayudantes-linea').text()).toBe('1 ayudante')
  })
})
