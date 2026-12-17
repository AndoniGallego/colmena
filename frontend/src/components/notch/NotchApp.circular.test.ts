// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'

const modo = ref<'cerrado' | 'panel' | 'aviso'>('cerrado')
const resumen = ref({ teToca: 0, trabajando: 0, termino: 0 })
const cerrarPanel = vi.fn(() => {
  if (modo.value === 'panel') modo.value = 'cerrado'
})

vi.mock('../../state/notchEnjambre', async () => {
  const { ref: r } = await import('vue')
  return { abejas: r([{ lugar: 0, session_id: 's', pane_id: 'p', estado: 'te-toca', desdeMs: 1, urgente: false }]), urgente: r(false) }
})
vi.mock('../../motion', async () => {
  const { ref: r } = await import('vue')
  return {
    gsap: { set() {}, to() {}, fromTo() {}, from() {}, killTweensOf() {} },
    isSoft: () => true,
    soft: r(true),
    useGsap: () => ({ run: (fn: () => void) => fn() }),
  }
})
vi.mock('../BrandMark.vue', () => ({ default: { name: 'BrandMark', template: '<span />' } }))
vi.mock('./NotchPill.vue', () => ({
  default: defineComponent({
    name: 'NotchPill',
    props: { foco: Boolean, circular: Boolean, modo: String, etiqueta: String },
    setup(props, { slots }) {
      return () => h('div', { class: ['pill-stub', { circular: props.circular }], 'data-etiqueta': props.etiqueta }, [slots.cara?.(), slots.acciones?.()])
    },
  }),
}))
vi.mock('./NotchEnjambre.vue', () => ({ default: { name: 'NotchEnjambre', template: '<i class="enjambre-stub" />' } }))
vi.mock('./NotchBarra.vue', () => ({ default: { name: 'NotchBarra', template: '<div />' } }))
vi.mock('../../state/notchBarra', async () => {
  const { ref: r } = await import('vue')
  return { textoBarra: r(''), enfocarBarra: r(0) }
})
vi.mock('./NotchPanel.vue', () => ({ default: { name: 'NotchPanel', template: '<div class="panel-stub" />' } }))
vi.mock('./NotchAviso.vue', () => ({ default: { name: 'NotchAviso', template: '<div />' } }))
vi.mock('./NotchLogin.vue', () => ({ default: { name: 'NotchLogin', template: '<div />' } }))
vi.mock('./NotchCaptura.vue', () => ({
  default: {
    name: 'NotchCaptura',
    emits: ['guardada', 'cerrar'],
    template: '<div class="captura-stub" />',
  },
}))
vi.mock('../../state/app', async () => {
  const { ref: r } = await import('vue')
  return { auth: r('ready'), pcNudoActivo: r(false), boardState: r({ connection: 'connecting' }) }
})
vi.mock('../../state/notch', () => ({
  iniciarContadorBandeja: () => () => {},
  modo,
  enVivo: ref(false),
  sesiones: computed(() => []),
  alternarPanel: vi.fn(),
  cerrarPanel,
  abrirSesion: vi.fn(),
  abrirColmena: vi.fn(),
  abrirReunion: vi.fn(),
  cerrarReunion: vi.fn(),
  setPuente: vi.fn(),
  puente: () => ({ enPrograma: false, ventanaEnNotch: async () => false }),
  iniciarEscuchaNotas: vi.fn(),
}))
vi.mock('../../state/notchAvisos', () => ({ avisoActual: ref(null), cerrarAviso: vi.fn(), iniciarAvisosNotch: vi.fn() }))
vi.mock('../../state/toastAvisos', () => ({ iniciarToastAvisos: vi.fn() }))
vi.mock('../../state/notchResumen', () => ({
  resumenVisible: resumen,
  iniciarResumenVisible: vi.fn(),
}))
vi.mock('../../state/pedidosPestana', () => ({ initPedidosPestana: vi.fn() }))
vi.mock('../../lib/notchPuente', () => ({ crearPuente: () => ({}), escuchar: async () => false, escucharDato: async () => false, avisarIdioma: () => {} }))

const { default: NotchApp } = await import('./NotchApp.vue')

// El notch cerrado es una colmena redonda: el logo del panal con la luz de las sesiones, sin texto ni números al
// costado (pedido de Ando). Abierto (el panel), la fila de arriba vuelve a decir el resumen como hoy.
describe('NotchApp: notch cerrado circular', () => {
  beforeEach(() => {
    modo.value = 'cerrado'
    resumen.value = { teToca: 0, trabajando: 0, termino: 0 }
  })

  it('cerrado: la cara es la colmena sola, redonda y sin resumen de texto', async () => {
    resumen.value = { teToca: 0, trabajando: 3, termino: 1 }
    const w = mount(NotchApp)
    await flushPromises()
    expect(w.find('.pill-stub').classes()).toContain('circular')
    expect(w.find('.enjambre-stub').exists()).toBe(true)
    expect(w.find('.lbl').exists()).toBe(false)
    expect(w.find('.toca-insignia').exists()).toBe(false)
    w.unmount()
  })

  it('la cara se anuncia con el resumen', async () => {
    resumen.value = { teToca: 1, trabajando: 3, termino: 1 }
    const w = mount(NotchApp)
    await flushPromises()
    const e = w.get('.pill-stub').attributes('data-etiqueta')!
    expect(e.startsWith('Colmena: ')).toBe(true)
    expect(e).toContain('3 Trabajando')
    expect(e).not.toContain('·')
    w.unmount()
  })

  it('cerrado con sesiones que te tocan: nada al costado del panal (lo dice el centro en miel)', async () => {
    resumen.value = { teToca: 2, trabajando: 3, termino: 0 }
    const w = mount(NotchApp)
    await flushPromises()
    expect(w.find('.toca-insignia').exists()).toBe(false)
    expect(w.find('.mark-wrap').element.parentElement!.textContent!.trim()).toBe('')
    w.unmount()
  })

  it('la colmena mide 36 cerrada (el círculo de 44, como la pastilla de antes) y 54 en el panel abierto (con avatares)', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    expect(w.get('.enjambre-stub').attributes('lado')).toBe('36')
    expect(w.get('.enjambre-stub').attributes('cerrado')).toBe('true')
    modo.value = 'panel'
    await flushPromises()
    expect(w.get('.enjambre-stub').attributes('lado')).toBe('54')
    expect(w.get('.enjambre-stub').attributes('cerrado')).toBe('false')
    w.unmount()
  })

  it('abierto: vuelve la fila con el resumen y no hay insignia', async () => {
    resumen.value = { teToca: 2, trabajando: 3, termino: 0 }
    const w = mount(NotchApp)
    await flushPromises()
    modo.value = 'panel'
    await flushPromises()
    expect(w.find('.pill-stub').classes()).not.toContain('circular')
    expect(w.find('.lbl').exists()).toBe(true)
    expect(w.find('.toca-insignia').exists()).toBe(false)
    w.unmount()
  })
})
