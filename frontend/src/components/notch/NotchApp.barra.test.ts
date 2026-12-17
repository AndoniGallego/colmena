// @vitest-environment jsdom
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import type { AvisoNotch } from '../../lib/notchAvisos'

const modo = ref<'cerrado' | 'panel' | 'aviso'>('cerrado')
const focoPill = vi.hoisted(() => ({ valor: null as boolean | null }))
const barra = vi.hoisted(() => ({ texto: null as null | { value: string }, enfocar: null as null | { value: number } }))
const avisoActual = ref<AvisoNotch | null>(null)
const alternarPanel = vi.fn(() => {
  modo.value = modo.value === 'panel' ? 'cerrado' : 'panel'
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
    emits: ['alternar'],
    setup(props, { slots, emit }) {
      return () => {
        focoPill.valor = props.foco
        return h('div', { class: 'pill-stub' }, [
          h('button', { class: 'cara', onClick: () => emit('alternar') }),
          h('div', { class: 'cuerpo' }, slots.cuerpo?.()),
          slots.pie ? h('div', { class: 'pie' }, slots.pie()) : null,
        ])
      }
    },
  }),
}))
vi.mock('./NotchPanel.vue', () => ({ default: { name: 'NotchPanel', template: '<div class="panel-stub" />' } }))
vi.mock('./NotchBarra.vue', () => ({ default: { name: 'NotchBarra', props: ['sinConexion'], template: '<div class="barra-stub" />' } }))
vi.mock('./NotchAviso.vue', () => ({ default: { name: 'NotchAviso', template: '<div class="aviso-stub" />' } }))
vi.mock('./NotchLogin.vue', () => ({ default: { name: 'NotchLogin', template: '<div />' } }))
vi.mock('./NotchCaptura.vue', () => ({ default: { name: 'NotchCaptura', template: '<div />' } }))
vi.mock('../../state/app', async () => {
  const { ref: r } = await import('vue')
  return { auth: r('ready'), pcNudoActivo: r(false), boardState: r({ connection: 'live' }) }
})
vi.mock('../../state/notchBarra', async () => {
  const { ref: r } = await import('vue')
  barra.texto = r('')
  barra.enfocar = r(0)
  return { textoBarra: barra.texto, enfocarBarra: barra.enfocar }
})
vi.mock('../../state/notch', () => ({
  iniciarContadorBandeja: () => () => {},
  modo,
  enVivo: ref(true),
  sesiones: computed(() => []),
  alternarPanel,
  cerrarPanel: vi.fn(),
  abrirSesion: vi.fn(),
  abrirColmena: vi.fn(),
  abrirReunion: vi.fn(),
  cerrarReunion: vi.fn(),
  cerrarGuia: vi.fn(),
  setPuente: vi.fn(),
  puente: () => ({ enPrograma: false, ventanaEnNotch: async () => false }),
  iniciarEscuchaNotas: vi.fn(),
}))
vi.mock('../../state/notchAvisos', () => ({ avisoActual, cerrarAviso: vi.fn(), iniciarAvisosNotch: vi.fn() }))
vi.mock('../../state/toastAvisos', () => ({ iniciarToastAvisos: vi.fn() }))
vi.mock('../../state/notchResumen', () => ({
  resumenVisible: ref({ teToca: 0, trabajando: 0, termino: 0 }),
  iniciarResumenVisible: vi.fn(),
}))
vi.mock('../../state/pedidosPestana', () => ({ initPedidosPestana: vi.fn() }))
vi.mock('../../lib/notchPuente', () => ({ crearPuente: () => ({}), escuchar: async () => false, escucharDato: async () => false, avisarIdioma: () => {} }))

await import('../../state/notchBarra')
const { default: NotchApp } = await import('./NotchApp.vue')

let w: VueWrapper | null = null

async function montar() {
  w = mount(NotchApp, { attachTo: document.body })
  await flushPromises()
  return w
}

const tecla = (key: string, init: KeyboardEventInit = {}, target: EventTarget = window) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(e)
  return e
}

beforeEach(() => {
  modo.value = 'cerrado'
  avisoActual.value = null
  barra.texto!.value = ''
  barra.enfocar!.value = 0
})

afterEach(() => {
  w?.unmount()
  w = null
  document.body.innerHTML = ''
})

describe('NotchApp y la barra', () => {
  it('con el panel, la barra va en el pie, fuera del cuerpo', async () => {
    await montar()
    modo.value = 'panel'
    await flushPromises()
    expect(w!.find('.pie .barra-stub').exists()).toBe(true)
    expect(w!.find('.cuerpo .barra-stub').exists()).toBe(false)
    expect(w!.find('.cuerpo .panel-stub').exists()).toBe(true)
  })

  it('con un aviso a la vista no hay barra', async () => {
    avisoActual.value = { id: 1, kind: 'done', titulo: 'x', cuerpo: 'y', session_id: 's1' }
    modo.value = 'aviso'
    await montar()
    expect(w!.find('.aviso-stub').exists()).toBe(true)
    expect(w!.find('.barra-stub').exists()).toBe(false)
  })

  it('abierto por Ando, una tecla imprimible va a la barra con esa letra', async () => {
    await montar()
    await w!.get('button.cara').trigger('click')
    await flushPromises()
    expect(modo.value).toBe('panel')
    expect(focoPill.valor).toBe(true)
    const e = tecla('h')
    expect(e.defaultPrevented).toBe(true)
    expect(barra.texto!.value).toBe('h')
    expect(barra.enfocar!.value).toBe(1)
  })

  it('con un campo enfocado, con modificadores o con teclas que no escriben, no se mete', async () => {
    await montar()
    await w!.get('button.cara').trigger('click')
    await flushPromises()
    const input = document.createElement('input')
    document.body.appendChild(input)
    tecla('h', {}, input)
    tecla('c', { ctrlKey: true })
    tecla('Tab')
    tecla('ArrowDown')
    expect(barra.texto!.value).toBe('')
    expect(barra.enfocar!.value).toBe(0)
  })

  it('con el Buen día (abierto solo, sin foco) tipear no hace nada', async () => {
    await montar()
    modo.value = 'panel'
    await flushPromises()
    expect(focoPill.valor).toBe(false)
    tecla('h')
    expect(barra.texto!.value).toBe('')
    expect(barra.enfocar!.value).toBe(0)
  })

  it('el atajo Escribir (enfocarBarra) le da el foco a la ventana', async () => {
    await montar()
    modo.value = 'panel'
    barra.enfocar!.value++
    await flushPromises()
    expect(focoPill.valor).toBe(true)
  })
})
