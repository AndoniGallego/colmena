// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'

const h = vi.hoisted(() => ({
  oyentes: {} as Record<string, (p: unknown) => void>,
  mostrarReunion: vi.fn(),
  ventanaEnNotch: vi.fn(async () => false),
}))

vi.mock('../../motion', async () => {
  const { ref: r } = await import('vue')
  return {
    gsap: { set() {}, to() {}, fromTo() {}, from() {}, killTweensOf() {} },
    isSoft: () => true,
    soft: r(true),
    useGsap: () => ({ run: (fn: () => void) => fn() }),
  }
})
vi.mock('../logo/LogoPanal.vue', () => ({ default: { name: 'LogoPanal', template: '<span />' } }))
vi.mock('./NotchPill.vue', () => ({
  default: defineComponent({
    name: 'NotchPill',
    props: ['ocultarEscucha'],
    template: '<div><div class="cara"><slot name="cara" /><slot name="extra" /></div><div class="cuerpo"><slot name="cuerpo" /></div></div>',
  }),
}))
vi.mock('./NotchPanel.vue', () => ({ default: { name: 'NotchPanel', template: '<div class="panel-stub" />' } }))
vi.mock('./NotchAviso.vue', () => ({ default: { name: 'NotchAviso', template: '<div />' } }))
vi.mock('./NotchLogin.vue', () => ({ default: { name: 'NotchLogin', template: '<div />' } }))
vi.mock('./NotchReunion.vue', () => ({ default: { name: 'NotchReunion', template: '<div />' } }))
vi.mock('../../state/app', async () => {
  const { ref: r } = await import('vue')
  return { auth: r('ready'), pcNudoActivo: r(false), boardState: r({ connection: 'connecting' }) }
})
vi.mock('../../state/notas', async () => {
  const { ref: r, shallowRef: sr } = await import('vue')
  return { crearNota: vi.fn(), pendientes: r(0), notas: sr([]), marcarHecha: vi.fn() }
})
vi.mock('../../lib/notasCola', () => ({ vaciarCola: vi.fn() }))
vi.mock('../../state/reunion', async () => {
  const { ref: r } = await import('vue')
  return { reunion: r({ reunion: 'r1', estado: 'escuchando', lineas: [] as { id: string; tipo: string; texto: string }[] }), terminar: vi.fn() }
})
const puenteFalso = { enPrograma: true, mostrarReunion: h.mostrarReunion, ventanaEnNotch: h.ventanaEnNotch }
vi.mock('../../state/notch', () => ({
  iniciarContadorBandeja: () => () => {},
  modo: ref('cerrado'),
  celdas: computed(() => []),
  enVivo: ref(false),
  grupos: computed(() => ({ teToca: [], trabajando: [], termino: [], otras: [], fuera: 0 })),
  sesiones: computed(() => []),
  alternarPanel: vi.fn(),
  cerrarPanel: vi.fn(),
  cerrarNotas: vi.fn(),
  abrirSesion: vi.fn(),
  abrirColmena: vi.fn(),
  abrirReunion: vi.fn(),
  cerrarReunion: vi.fn(),
  abrirNotas: vi.fn(),
  setPuente: vi.fn(),
  puente: () => puenteFalso,
  iniciarEscuchaNotas: vi.fn(),
}))
vi.mock('../../state/notchAvisos', () => ({ avisoActual: ref(null), cerrarAviso: vi.fn(), iniciarAvisosNotch: vi.fn() }))
vi.mock('../../state/toastAvisos', () => ({ iniciarToastAvisos: vi.fn() }))
vi.mock('../../state/notchResumen', () => ({
  resumenVisible: ref({ teToca: 0, trabajando: 0, termino: 0 }),
  iniciarResumenVisible: vi.fn(),
}))
vi.mock('../../state/pedidosPestana', () => ({ initPedidosPestana: vi.fn() }))
vi.mock('../../lib/registroPuente', () => ({ iniciarRegistroNotch: () => () => undefined, crearReporteConexion: () => () => undefined }))
vi.mock('../../lib/notchPuente', () => ({
  crearPuente: () => ({}),
  avisarIdioma: () => {},
  escuchar: async () => false,
  escucharDato: async (ev: string, cb: (p: unknown) => void) => {
    h.oyentes[ev] = cb
    return true
  },
}))

const { reunion } = await import('../../state/reunion')
const { default: NotchApp } = await import('./NotchApp.vue')

const chip = (w: ReturnType<typeof mount>) => w.find('button.chip-reunion')

describe('NotchApp con la ventana Reunión guardada', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  beforeEach(() => {
    h.oyentes = {}
    h.mostrarReunion.mockClear()
    reunion.value = { reunion: 'r1', estado: 'escuchando', lineas: [{ id: 'a', tipo: 'pregunta', texto: 'vieja' }] } as never
  })

  it('al guardarse aparece la pastilla y el puntito de la cara se esconde', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    expect(chip(w).exists()).toBe(true)
    expect(w.getComponent({ name: 'NotchPill' }).props('ocultarEscucha')).toBe(true)
    w.unmount()
  })

  it('cuenta solo las preguntas y pedidos que llegan después de guardarla', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    expect(chip(w).find('.cuenta').exists()).toBe(false)
    reunion.value = { ...reunion.value, lineas: [...reunion.value.lineas, { id: 'b', tipo: 'pregunta', texto: 'nueva' }] } as never
    await flushPromises()
    expect(chip(w).find('.cuenta').text()).toBe('1')
    w.unmount()
  })

  it('tocarla trae la ventana de vuelta: la puerta gira y al terminar la pastilla se va', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    vi.useFakeTimers()
    await chip(w).trigger('click')
    expect(h.mostrarReunion).toHaveBeenCalledWith(false, expect.any(Array))
    expect(w.find('.puerta').classes()).not.toContain('en-dorso')
    vi.runAllTimers()
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    w.unmount()
  })

  it('al acercarse la abejita el notch muestra el botón Reunión y al guardarse gira a la pastilla', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-puerta']!('llega')
    await flushPromises()
    expect(chip(w).exists()).toBe(true)
    expect(w.find('.puerta').classes()).not.toContain('en-dorso')
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    expect(w.find('.puerta').classes()).toContain('en-dorso')
    w.unmount()
  })

  it('mientras la abejita llega, tocar el botón Reunión no hace nada', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-puerta']!('llega')
    await flushPromises()
    await chip(w).trigger('click')
    expect(h.mostrarReunion).not.toHaveBeenCalled()
    expect(chip(w).exists()).toBe(true)
    w.unmount()
  })

  it('una puerta que quedó de una reunión cerrada no aparece al empezar otra', async () => {
    reunion.value = { ...reunion.value, estado: 'guardada' } as never
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-puerta']!('llega')
    await flushPromises()
    reunion.value = { ...reunion.value, estado: 'escuchando' } as never
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    w.unmount()
  })

  it('si la ventana sale sin tocar la pastilla (se cerró), la pastilla se va enseguida', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(false)
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    w.unmount()
  })

  it('si la reunión termina, la pastilla desaparece', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    reunion.value = { ...reunion.value, estado: 'guardada' } as never
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    w.unmount()
  })

  it('un aviso de guardada que llega con la reunión ya terminada no muestra la pastilla', async () => {
    reunion.value = { ...reunion.value, estado: 'guardada' } as never
    const w = mount(NotchApp)
    await flushPromises()
    h.oyentes['reunion-en-notch']!(true)
    await flushPromises()
    expect(chip(w).exists()).toBe(false)
    w.unmount()
  })

  it('al recargarse, si el estado de la reunión llega después del aviso de guardada, la pastilla sigue', async () => {
    reunion.value = { ...reunion.value, estado: 'inactiva' } as never
    h.ventanaEnNotch.mockResolvedValueOnce(true)
    const w = mount(NotchApp)
    await flushPromises()
    reunion.value = { ...reunion.value, estado: 'escuchando' } as never
    await flushPromises()
    expect(chip(w).exists()).toBe(true)
    w.unmount()
  })

  it('al recargarse pregunta si la ventana estaba guardada', async () => {
    h.ventanaEnNotch.mockResolvedValueOnce(true)
    const w = mount(NotchApp)
    await flushPromises()
    expect(chip(w).exists()).toBe(true)
    w.unmount()
  })
})
