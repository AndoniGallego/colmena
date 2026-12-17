// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'

const modo = ref<'cerrado' | 'panel' | 'aviso'>('cerrado')
const focoPill = vi.hoisted(() => ({ valor: null as boolean | null }))
const cerrarPanel = vi.fn(() => {
  if (modo.value === 'panel') modo.value = 'cerrado'
})

vi.mock('../../state/notchEnjambre', async () => {
  const { ref: r } = await import('vue')
  return { abejas: r([]), urgente: r(false) }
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
    props: { foco: Boolean },
    setup(props) {
      return () => {
        focoPill.valor = props.foco
        return null
      }
    },
  }),
}))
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
  resumenVisible: ref({ teToca: 0, trabajando: 0, termino: 0 }),
  iniciarResumenVisible: vi.fn(),
}))
vi.mock('../../state/pedidosPestana', () => ({ initPedidosPestana: vi.fn() }))
vi.mock('../../lib/notchPuente', () => ({ crearPuente: () => ({}), escuchar: async () => false, escucharDato: async () => false, avisarIdioma: () => {} }))

const { default: NotchApp } = await import('./NotchApp.vue')
const { GRACIA_BLUR_MS } = await import('../../lib/notchFoco')

// Ruling P3: el "Buen día" abre el panel sin foco, así que la ventana no recibe blur y no se cierra sola;
// una vez que Ando lo toca (la ventana tiene el foco), el blur lo cierra como siempre.
describe('NotchApp con el Buen día', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    modo.value = 'cerrado'
    cerrarPanel.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('abierto solo (sin foco y sin blur) el panel sigue abierto', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    modo.value = 'panel'
    await flushPromises()
    expect(focoPill.valor).toBe(false)
    vi.advanceTimersByTime(GRACIA_BLUR_MS * 10)
    await flushPromises()
    expect(cerrarPanel).not.toHaveBeenCalled()
    expect(modo.value).toBe('panel')
    w.unmount()
  })

  it('una vez tocado, perder el foco lo cierra como hoy', async () => {
    const w = mount(NotchApp)
    await flushPromises()
    modo.value = 'panel'
    await flushPromises()
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(GRACIA_BLUR_MS)
    await flushPromises()
    expect(cerrarPanel).toHaveBeenCalledTimes(1)
    expect(modo.value).toBe('cerrado')
    w.unmount()
  })
})
