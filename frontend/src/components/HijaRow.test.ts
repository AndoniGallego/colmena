// @vitest-environment jsdom
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '../api/types'
import type { NodoHija } from '../lib/arbolHijas'

vi.mock('../state/ordenTablero', async () => {
  const { ref } = await import('vue')
  return { desplegadasGuardado: ref<string[]>([]), alternarDesplegada: vi.fn() }
})
vi.mock('../state/session', () => ({ openSessionChat: vi.fn() }))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render(this: { name: string }) { return h('i', { class: 'icon', 'data-name': this.name }) } } }))

import HijaRow from './HijaRow.vue'
import { openSessionChat } from '../state/session'
import { openClose } from '../state/cerrar'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'wX:p1', kind: 'claude', status: 'working', session_id: 's-h1', title: 'Arreglar login', doing: 'Corre los tests', pending: '',
  asks_user: false, last_activity: null, ...extra,
})
const nodo = (a: Agent, extra: Partial<NodoHija> = {}): NodoHija => ({ agent: a, wsLabel: 'Copia', wsNumber: 3, tabId: 'wX:t1', tabLabel: 'tests', hijas: [], ...extra })
const montar = (n: NodoHija) => mount(HijaRow, { props: { nodo: n, indice: 2 } })

describe('HijaRow', () => {
  beforeEach(() => {
    vi.mocked(openSessionChat).mockClear()
    vi.mocked(openClose).mockClear()
  })

  it('tocar la fila abre el chat de la hija', async () => {
    const w = montar(nodo(agente()))
    const abrir = w.get('.hija-abrir')
    expect(abrir.element.tagName).toBe('BUTTON')
    expect(abrir.attributes('aria-label')).toBe('Abrir el chat de tests')
    await abrir.trigger('click')
    expect(openSessionChat).toHaveBeenCalledWith('s-h1')
    expect((w.get('.hija').element as HTMLElement).style.getPropertyValue('--i')).toBe('2')
  })

  it('lleva data-pane para que el tablero pueda llevarla a la vista', () => {
    expect(montar(nodo(agente())).get('.hija').attributes('data-pane')).toBe('wX:p1')
  })

  it('sin session_id no es tocable', async () => {
    const w = montar(nodo(agente({ session_id: '' })))
    const abrir = w.get('.hija-abrir')
    expect(abrir.element.tagName).toBe('DIV')
    await abrir.trigger('click')
    expect(openSessionChat).not.toHaveBeenCalled()
  })

  it('terminada: atenuada, con tilde y una ✕ que abre el cierre de su pestaña', async () => {
    const w = montar(nodo(agente({ status: 'done' })))
    expect(w.get('.hija').classes()).toContain('terminada')
    expect(w.find('.hija-punto [data-name="check"]').exists()).toBe(true)
    const x = w.get('button.hija-cerrar')
    expect(x.attributes('aria-label')).toBe('Cerrar tests')
    await x.trigger('click')
    expect(openClose).toHaveBeenCalledWith({
      tipo: 'tab', targetId: 'wX:t1', label: 'tests', tabCount: 1, origen: 'manual', destino: 'Copia / tests', porQue: '',
    })
    expect(openSessionChat).not.toHaveBeenCalled()
  })

  it('idle con estado cerrado sigue terminada aunque Ando ya la haya visto', () => {
    const w = montar(nodo(agente({ status: 'idle', estado: { hizo: 'Migró la columna' } })))
    expect(w.get('.hija').classes()).toContain('terminada')
    expect(w.find('.hija-punto [data-name="check"]').exists()).toBe(true)
    expect(w.get('.hija-punto').attributes('data-tono')).toBe('done')
    expect(w.find('button.hija-cerrar').exists()).toBe(true)
  })

  it('sin wsLabel el destino usa el número del espacio', async () => {
    const w = montar(nodo(agente({ status: 'done' }), { wsLabel: '' }))
    await w.get('.hija-cerrar').trigger('click')
    expect(vi.mocked(openClose).mock.calls[0]![0].destino).toBe('Workspace 3 / tests')
  })

  it('no terminada no tiene ✕', () => {
    const w = montar(nodo(agente()))
    expect(w.find('.hija-cerrar').exists()).toBe(false)
    expect(w.get('.hija').classes()).not.toContain('terminada')
  })

  it('si pregunta muestra la pregunta; si trabaja, lo que hace', () => {
    const preg = montar(nodo(agente({ asks_user: true, pending: '¿Borro la **rama**?' })))
    expect(preg.get('.hija-linea').text()).toBe('¿Borro la rama?')
    expect(preg.get('.hija-punto').attributes('data-tono')).toBe('blocked')
    const trab = montar(nodo(agente()))
    expect(trab.get('.hija-linea').text()).toBe('Corre los tests')
    expect(trab.get('.hija-punto').attributes('data-tono')).toBe('working')
  })

  it('el título sale de tituloTarjeta (sin nombre propio de pestaña, el de la sesión)', () => {
    expect(montar(nodo(agente(), { tabLabel: '2' })).get('.hija-titulo').text()).toBe('Arreglar login')
  })

  it('lo que le pasan en el slot (la línea de sus hijas) va debajo de su fila', () => {
    const w = mount(HijaRow, { props: { nodo: nodo(agente()), indice: 0 }, slots: { default: () => h('div', { class: 'sub' }) } })
    const hijos = [...w.get('.hija').element.children].map((x) => x.className)
    expect(hijos).toEqual(['hija-fila', 'sub'])
  })
})
