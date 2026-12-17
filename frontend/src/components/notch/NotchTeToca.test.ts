// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SesionNotch } from '../../lib/notchCeldas'
import type { EstadoTarjeta } from '../../state/notchTarjetas'

const m = vi.hoisted(() => ({ soft: false, fromTo: vi.fn() }))

vi.mock('../../motion', async () => {
  const { ref } = await import('vue')
  return {
    gsap: { set() {}, to() {}, fromTo: m.fromTo, killTweensOf() {}, timeline: () => ({ to() { return this }, fromTo() { return this } }) },
    isSoft: () => m.soft,
    soft: ref(false),
    useGsap: () => ({ run: <T,>(fn: () => T) => fn() }),
  }
})

vi.mock('../../lib/notchMovimientoPanel', async (orig) => ({
  ...(await orig<typeof import('../../lib/notchMovimientoPanel')>()),
  entrarTarjeta: vi.fn(() => null),
  salirTarjeta: vi.fn(() => new Promise<void>(() => {})),
  dibujarTilde: vi.fn(() => null),
  pulsoTarjeta: vi.fn(() => null),
  irATarjeta: vi.fn(() => null),
  fundirTexto: vi.fn((_el: HTMLElement, cambiar: () => void) => {
    cambiar()
    return null
  }),
  plegar: vi.fn(() => null),
  animarFlip: vi.fn(() => null),
}))

vi.mock('../../state/notchTarjetas', async () => {
  const { reactive, ref } = await import('vue')
  return {
    tarjetas: reactive(new Map()),
    pulsarTarjeta: ref(null),
    responder: vi.fn(() => Promise.resolve()),
    reintentar: vi.fn(() => Promise.resolve()),
    soltar: vi.fn(),
    mandarComoMensaje: vi.fn(() => ''),
  }
})

vi.mock('../../state/notchBarra', () => ({ ponerEnBarra: vi.fn() }))

import * as mov from '../../lib/notchMovimientoPanel'
import * as est from '../../state/notchTarjetas'
import NotchTeToca from './NotchTeToca.vue'

const NOW = Date.parse('2026-12-15T12:00:00Z')

function sesion(n: number, desdeMs = n): SesionNotch {
  return {
    pane_id: `p${n}`,
    session_id: `s${n}`,
    titulo: `Sesión ${n}`,
    donde: 'PS9',
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado: 'te-toca',
    motivo: 'pregunta',
    preguntas: 1,
    desdeMs,
    linea: 'Te toca',
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: null,
    hue: 40,
    traba: false,
  }
}

const cinco = [1, 2, 3, 4, 5].map((n) => sesion(n))
const tarjetasDe = (w: ReturnType<typeof mount>) => w.findAll('[data-sid]').map((t) => t.attributes('data-sid'))

function estado(sid: string, fase: EstadoTarjeta['fase']) {
  est.tarjetas.set(sid, { sid, forma: { tipo: 'abrir', motivo: 'Responder en Colmena' }, bloques: [], huella: null, fase, error: '', borrador: '', idEnvio: null })
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  est.tarjetas.clear()
  est.pulsarTarjeta.value = null
  vi.clearAllMocks()
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe.each([false, true])('NotchTeToca (isSoft = %s)', (soft) => {
  beforeEach(() => {
    m.soft = soft
  })

  it('5 sesiones: 3 tarjetas y "y 2 más"; al tocarlo, las 5', async () => {
    const w = mount(NotchTeToca, { props: { sesiones: cinco, now: NOW }, attachTo: document.body })
    expect(tarjetasDe(w)).toHaveLength(3)
    const mas = w.find('[data-mas]')
    expect(mas.text()).toBe('y 2 más')
    await mas.trigger('click')
    await nextTick()
    expect(tarjetasDe(w)).toHaveLength(5)
    expect(mov.plegar).toHaveBeenCalledWith(expect.any(HTMLElement), true, soft)
    expect(w.find('[data-mas]').exists()).toBe(false)
  })

  it('primero la que espera hace más', () => {
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1, 300), sesion(2, 100), sesion(3, 200)], now: NOW } })
    expect(tarjetasDe(w)).toEqual(['s2', 's3', 's1'])
  })

  it('la abeja va plana debajo de su reina, sin sangría ni flecha; la reina fuera de la lista se nombra arriba', () => {
    const w = mount(NotchTeToca, {
      props: { sesiones: [sesion(1, 100), sesion(3, 150), { ...sesion(2, 300), madre: 's1' }], now: NOW },
    })
    expect(tarjetasDe(w)).toEqual(['s1', 's2', 's3'])
    const hija = w.get('[data-sid="s2"]')
    expect(hija.find('[data-hija]').exists()).toBe(true)
    expect(hija.attributes('style') ?? '').not.toContain('margin-left')
    expect(hija.text()).not.toContain('↳')
    expect(hija.get('[data-hija]').text()).toContain('la lanzó Sesión 1')
    expect(w.get('[data-sid="s1"]').find('[data-hija]').exists()).toBe(false)

    const sola = mount(NotchTeToca, {
      props: { sesiones: [{ ...sesion(2), madre: 's9' }, { ...sesion(9), estado: 'trabajando' }], now: NOW },
    })
    expect(sola.get('[data-sid="s2"]').find('[data-hija]').exists()).toBe(false)
    expect(sola.get('[data-sid="s2"] [data-lugar]').text()).toBe('Acme · 1 · la lanzó Sesión 9')
  })

  it('solo las que esperan: las demás no son tarjetas', () => {
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1), { ...sesion(2), estado: 'trabajando' }], now: NOW } })
    expect(tarjetasDe(w)).toEqual(['s1'])
  })

  it('sin nadie que espere no dibuja nada', () => {
    const w = mount(NotchTeToca, { props: { sesiones: [], now: NOW } })
    expect(w.find('[data-sid]').exists()).toBe(false)
  })

  it('dos que llegan juntas entran juntas: la entrada de una no corta a medio camino la de la otra', async () => {
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1)], now: NOW }, attachTo: document.body })
    await nextTick()
    await w.setProps({ sesiones: [sesion(1), sesion(2), sesion(3)] })
    await nextTick()
    expect(mov.entrarTarjeta).not.toHaveBeenCalled()
    expect(m.fromTo).toHaveBeenCalledTimes(1)
    const [els] = m.fromTo.mock.calls[0] as unknown as [HTMLElement[]]
    expect(els).toEqual([w.get('[data-sid="s2"]').element, w.get('[data-sid="s3"]').element])
  })

  it('con el panel cerrado (no se ve) no anima: GSAP sacaría la tarjeta del DOM para medirla', async () => {
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1)], now: NOW }, attachTo: document.body })
    await nextTick()
    await w.setProps({ sesiones: [sesion(1), sesion(2)] })
    await nextTick()
    expect(mov.entrarTarjeta).not.toHaveBeenCalled()
    expect(m.fromTo).not.toHaveBeenCalled()
    expect(tarjetasDe(w)).toEqual(['s1', 's2'])
  })

  it('al abrir no anima la entrada; una tarjeta que llega después, sí', async () => {
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1)], now: NOW }, attachTo: document.body })
    await nextTick()
    expect(mov.entrarTarjeta).not.toHaveBeenCalled()
    await w.setProps({ sesiones: [sesion(1), sesion(2)] })
    await nextTick()
    expect(mov.entrarTarjeta).toHaveBeenCalledTimes(1)
    const [el, hermanos, s] = vi.mocked(mov.entrarTarjeta).mock.calls[0]
    expect(el.getAttribute('data-sid')).toBe('s2')
    expect(hermanos).toContain(w.find('[data-sid="s1"]').element)
    expect(s).toBe(soft)
  })

  it('una tarjeta respondida se queda hasta terminar su salida aunque la sesión ya no espere', async () => {
    estado('s1', 'enviado')
    const w = mount(NotchTeToca, { props: { sesiones: [sesion(1)], now: NOW } })
    await w.setProps({ sesiones: [{ ...sesion(1), estado: 'trabajando' }] })
    expect(tarjetasDe(w)).toEqual(['s1'])
    est.tarjetas.delete('s1')
    await nextTick()
    expect(tarjetasDe(w)).toEqual([])
  })

  it('la barra pide resaltar una tarjeta escondida: despliega, la lleva a la vista y pulsa', async () => {
    const w = mount(NotchTeToca, { props: { sesiones: cinco, now: NOW }, attachTo: document.body })
    est.pulsarTarjeta.value = { sid: 's5', n: 1 }
    await flushPromises()
    expect(tarjetasDe(w)).toHaveLength(5)
    const el = w.find('[data-sid="s5"]').element
    expect(mov.irATarjeta).toHaveBeenCalledWith(expect.any(HTMLElement), el, soft)
    expect(mov.pulsoTarjeta).toHaveBeenCalledWith(el, soft)
  })

  it('"y N más" no lleva un aria-expanded fijo', () => {
    const w = mount(NotchTeToca, { props: { sesiones: cinco, now: NOW } })
    expect(w.find('[data-mas]').attributes('aria-expanded')).toBeUndefined()
  })

  it('"y N más" usa .notch-toque', () => {
    const w = mount(NotchTeToca, { props: { sesiones: cinco, now: NOW } })
    expect(w.find('[data-mas]').classes()).toContain('notch-toque')
  })
})

const getClientRectsOriginal = Element.prototype.getClientRects
afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
})
