// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SesionNotch } from '../../lib/notchCeldas'

const mov = vi.hoisted(() => ({
  soft: false,
  fundirTexto: vi.fn((_el: HTMLElement, cambiar: () => void, _soft: boolean) => {
    cambiar()
    return null
  }),
  rodarNumero: vi.fn((_el: HTMLElement, _soft: boolean, cambiar?: () => void) => {
    cambiar?.()
    return null
  }),
  plegar: vi.fn(() => ({ eventCallback: (_n: string, fn: () => void) => fn() })),
  entrarTarjeta: vi.fn((_el: HTMLElement, _h: HTMLElement[], _soft: boolean) => null),
  gsap: { killTweensOf: vi.fn(), fromTo: vi.fn() },
  salirTarjeta: vi.fn(async (_el: HTMLElement, _hermanos: HTMLElement[], _soft: boolean) => undefined),
}))

vi.mock('../../motion', () => ({
  gsap: mov.gsap,
  isSoft: () => mov.soft,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))
vi.mock('../../lib/notchMovimientoPanel', () => ({
  DUR: { entra: 0.32, suave: 0.15 },
  fundirTexto: mov.fundirTexto,
  rodarNumero: mov.rodarNumero,
  plegar: mov.plegar,
  entrarTarjeta: mov.entrarTarjeta,
  salirTarjeta: mov.salirTarjeta,
  animarFlip: vi.fn(() => null),
  medirTops: () => new Map(),
  desplazamientosFlip: () => [],
}))

import NotchTrabajando from './NotchTrabajando.vue'

const NOW = Date.parse('2026-12-15T12:00:00Z')

function s(id: string, estado: SesionNotch['estado'], over: Partial<SesionNotch> = {}): SesionNotch {
  return {
    pane_id: 'p' + id,
    session_id: id,
    titulo: 'Sesión ' + id,
    donde: 'Acme · 1',
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado,
    motivo: null,
    preguntas: 0,
    desdeMs: null,
    linea: 'linea ' + id,
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: '2026-12-15T11:50:00Z',
    hue: 120,
    traba: false,
    ...over,
  }
}

const hace = (min: number) => new Date(NOW - min * 60_000).toISOString()

beforeEach(() => {
  vi.clearAllMocks()
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  mov.soft = false
})

const montar = (sesiones: SesionNotch[]) => mount(NotchTrabajando, {
    props: { sesiones, now: NOW },
    attachTo: document.body,
    global: { stubs: { transition: false, 'transition-group': false } },
  })

describe('NotchTrabajando', () => {
  it('la línea del lugar va arriba del título y la abeja va plana debajo de su reina, con el origen en texto chico y sin flecha', () => {
    const w = montar([
      s('h', 'trabajando', { madre: 'm', last_activity: hace(1) }),
      s('x', 'trabajando', { last_activity: hace(2) }),
      s('m', 'trabajando', { last_activity: hace(3) }),
    ])
    const filas = w.findAll('[data-fila="trabajando"]')
    expect(filas.map((f) => f.attributes('data-sid'))).toEqual(['x', 'm', 'h'])
    expect(filas[0].get('[data-lugar]').text()).toBe('Acme · 1')
    expect(filas[2].find('[data-hija]').exists()).toBe(true)
    expect(filas[2].attributes('style') ?? '').not.toContain('padding-left')
    expect(filas[2].text()).not.toContain('↳')
    expect(filas[2].get('[data-hija]').text()).toContain('la lanzó')
    expect(filas[1].find('[data-hija]').exists()).toBe(false)
  })

  it('con 6 trabajando muestra 4, de la actividad más reciente a la más vieja', () => {
    const w = montar([1, 6, 3, 5, 2, 4].map((m) => s('t' + m, 'trabajando', { last_activity: hace(m) })))
    const filas = w.findAll('[data-fila="trabajando"]')
    expect(filas).toHaveLength(4)
    expect(filas.map((f) => f.attributes('data-sid'))).toEqual(['t1', 't2', 't3', 't4'])
    expect(filas[1].text()).toContain('hace 2 min')
  })

  it('el paso es pasoEnPalabras y el avance va aparte, con números tabulares', () => {
    const w = montar([
      s('a', 'trabajando', { paso: { texto: 'make test', fuente: 'herramienta', herramienta: 'Bash', avance: '3/5' }, subagentes: 2 }),
    ])
    const fila = w.get('[data-fila="trabajando"]')
    expect(fila.get('.paso').text()).toBe('corre make test · 2 agentes')
    expect(fila.get('.avance').text()).toBe('3/5')
  })

  it('sin paso propio, la línea no repite el título (ni en la lista de todas)', async () => {
    const w = montar([
      s('a', 'trabajando', { titulo: 'Muse, Dance y freefall', linea: 'Muse, Dance y freefall' }),
      s('b', 'trabajando', { titulo: 'Portada', linea: 'edita portada.vue' }),
      s('c', 'tranquila', { titulo: 'Otra', linea: ' otra ' }),
    ])
    const filas = w.findAll('[data-fila="trabajando"]')
    expect(filas[0].find('.paso').exists()).toBe(false)
    expect(filas[0].text()).toBe('Acme · 1Muse, Dance y freefallhace 10 min')
    expect(filas[1].get('.paso').text()).toBe('edita portada.vue')
    await w.get('button.ver-todas').trigger('click')
    expect(w.findAll('[data-lista-todas] .paso').map((p) => p.text())).toEqual(['edita portada.vue'])
  })

  it('el avance de un plan que falla se pinta como bloqueado', () => {
    const w = montar([s('a', 'trabajando', { paso: { texto: 'tests', fuente: 'plan', avance: '2/5', falla: true } })])
    expect(w.get('.avance').classes()).toContain('falla')
  })

  it('cada fila lleva el avatar-anillo de su sesión (16 px), con su estado; la que terminó dice lo que hizo', () => {
    const w = montar([s('a', 'trabajando'), s('b', 'termino', { hizo: 'Dejó el MR listo' })])
    const fila = w.get('[data-fila="termino"]')
    const av = fila.get('.avatar-anillo')
    expect(av.attributes('style')).toContain('width: 16px')
    expect(fila.text()).toContain('Dejó el MR listo')
    expect(w.find('[data-fila="trabajando"] .avatar-anillo').exists()).toBe(true)
  })

  it('a lo sumo 2 terminadas', () => {
    const w = montar(['a', 'b', 'c'].map((id) => s(id, 'termino', { hizo: 'listo' })))
    expect(w.findAll('[data-fila="termino"]')).toHaveLength(2)
  })

  it('tocar una fila abre la sesión', async () => {
    const w = montar([s('a', 'trabajando')])
    await w.get('[data-fila="trabajando"]').trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['a']])
  })

  it('"Ver las 9 sesiones" despliega las 9, y cada una abre la suya', async () => {
    const todas = [
      ...[1, 2, 3, 4, 5].map((m) => s('t' + m, 'trabajando', { last_activity: hace(m) })),
      s('x', 'te-toca'),
      s('y', 'tranquila'),
      s('z', 'tranquila'),
      s('w', 'termino'),
    ]
    const w = montar(todas)
    const ver = w.get('button.ver-todas')
    expect(ver.text()).toBe('Ver las 9 sesiones')
    expect(w.find('[data-lista-todas]').exists()).toBe(false)
    await ver.trigger('click')
    const lista = w.get('[data-lista-todas]')
    expect(lista.findAll('button')).toHaveLength(9)
    expect(ver.element.compareDocumentPosition(lista.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(ver.attributes('aria-expanded')).toBe('true')
    expect(mov.plegar).toHaveBeenCalledWith(lista.element, true, false, expect.anything())
    await lista.findAll('button')[0].trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['t1']])
  })

  it('sin nadie trabajando ni terminado queda solo el link a todas', () => {
    const w = montar([s('x', 'te-toca'), s('y', 'tranquila')])
    expect(w.find('h3').exists()).toBe(false)
    expect(w.get('button.ver-todas').text()).toBe('Ver las 2 sesiones')
  })

  it('sin sesiones no dibuja nada', () => {
    const w = montar([])
    expect(w.find('section').exists()).toBe(false)
  })

  it('si cambia solo el número del avance, rueda el número y el texto queda', async () => {
    const paso = { texto: 'corre los tests', fuente: 'plan' as const, avance: '3/5' }
    const w = montar([s('a', 'trabajando', { paso })])
    await w.setProps({ sesiones: [s('a', 'trabajando', { paso: { ...paso, avance: '4/5' } })] })
    await nextTick()
    expect(mov.rodarNumero).toHaveBeenCalledTimes(1)
    expect(mov.fundirTexto).not.toHaveBeenCalled()
    expect(w.get('.avance').text()).toBe('4/5')
  })

  it('si cambia el paso, el texto se funde al nuevo', async () => {
    const w = montar([s('a', 'trabajando', { paso: { texto: 'uno', fuente: 'plan' } })])
    await w.setProps({ sesiones: [s('a', 'trabajando', { paso: { texto: 'dos', fuente: 'plan' } })] })
    await nextTick()
    expect(mov.fundirTexto).toHaveBeenCalledTimes(1)
    expect(mov.fundirTexto.mock.calls[0][2]).toBe(false)
    expect(w.get('.paso').text()).toBe('dos')
  })

  it('con movimiento reducido pasa soft a las funciones de movimiento', async () => {
    mov.soft = true
    const w = montar([s('a', 'trabajando', { paso: { texto: 'uno', fuente: 'plan' } })])
    await w.setProps({ sesiones: [s('a', 'trabajando', { paso: { texto: 'dos', fuente: 'plan' } })] })
    await nextTick()
    expect(mov.fundirTexto.mock.calls[0][2]).toBe(true)
  })

  it('una fila nueva entra con entrarTarjeta', async () => {
    const w = montar([s('a', 'trabajando', { last_activity: hace(2) })])
    await w.setProps({ sesiones: [s('b', 'trabajando', { last_activity: hace(1) }), s('a', 'trabajando', { last_activity: hace(2) })] })
    await flushPromises()
    expect(mov.entrarTarjeta).toHaveBeenCalledTimes(1)
    expect(mov.entrarTarjeta.mock.calls[0][0]).toBe(w.get('[data-sid="b"]').element)
  })

  it('varias que llegan juntas se funden juntas: una entrada no mata a medio camino la de otra', async () => {
    const w = montar([s('a', 'trabajando', { last_activity: hace(3) })])
    await w.setProps({
      sesiones: [s('b', 'trabajando', { last_activity: hace(1) }), s('c', 'trabajando', { last_activity: hace(2) }), s('a', 'trabajando', { last_activity: hace(3) })],
    })
    await flushPromises()
    expect(mov.entrarTarjeta).not.toHaveBeenCalled()
    const [els] = mov.gsap.fromTo.mock.calls[0] as unknown as [HTMLElement[]]
    expect(els).toEqual([w.get('[data-sid="b"]').element, w.get('[data-sid="c"]').element])
  })

  it('con el panel cerrado (no se ve) no anima: GSAP sacaría la fila del DOM para medirla', async () => {
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList
    const w = montar([s('a', 'trabajando', { last_activity: hace(2) })])
    await w.setProps({ sesiones: [s('b', 'trabajando', { last_activity: hace(1) })] })
    await flushPromises()
    expect(mov.entrarTarjeta).not.toHaveBeenCalled()
    expect(mov.salirTarjeta).not.toHaveBeenCalled()
    expect(w.findAll('[data-fila]').map((f) => f.attributes('data-sid'))).toEqual(['b'])
  })

  it('una fila que se va sale con salirTarjeta y lo de abajo sube', async () => {
    const w = montar([s('a', 'trabajando', { last_activity: hace(1) }), s('b', 'trabajando', { last_activity: hace(2) })])
    const a = w.get('[data-sid="a"]').element
    await w.setProps({ sesiones: [s('b', 'trabajando', { last_activity: hace(2) })] })
    await nextTick()
    expect(mov.salirTarjeta).toHaveBeenCalledTimes(1)
    expect(mov.salirTarjeta.mock.calls[0][0]).toBe(a)
  })
})

const getClientRectsOriginal = Element.prototype.getClientRects
afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
})
