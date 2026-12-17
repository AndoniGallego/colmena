// @vitest-environment jsdom
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BloquePregunta } from '../../api/types'
import type { SesionNotch } from '../../lib/notchCeldas'
import type { FormaRespuesta } from '../../lib/notchRespuesta'
import type { EstadoTarjeta, FaseTarjeta } from '../../state/notchTarjetas'

const m = vi.hoisted(() => ({ soft: false, salidas: [] as (() => void)[] }))

vi.mock('../../motion', async () => {
  const { ref } = await import('vue')
  return {
    gsap: { set() {}, to() {}, fromTo() {}, killTweensOf() {}, timeline: () => ({ to() { return this }, fromTo() { return this } }) },
    isSoft: () => m.soft,
    soft: ref(false),
    useGsap: () => ({ run: <T,>(fn: () => T) => fn() }),
  }
})

vi.mock('../../lib/notchMovimientoPanel', async (orig) => ({
  ...(await orig<typeof import('../../lib/notchMovimientoPanel')>()),
  entrarTarjeta: vi.fn(() => null),
  salirTarjeta: vi.fn(() => new Promise<void>((r) => m.salidas.push(r))),
  dibujarTilde: vi.fn(() => null),
  pulsoTarjeta: vi.fn(() => null),
  irATarjeta: vi.fn(() => null),
  fundirTexto: vi.fn((_el: HTMLElement, cambiar: () => void) => {
    cambiar()
    return null
  }),
  plegar: vi.fn(() => null),
  animarFlip: vi.fn(() => null),
  rodarNumero: vi.fn(() => null),
}))

vi.mock('../../state/notchTarjetas', async () => {
  const { reactive, ref } = await import('vue')
  return {
    tarjetas: reactive(new Map()),
    pulsarTarjeta: ref(null),
    responder: vi.fn(() => Promise.resolve()),
    reintentar: vi.fn(() => Promise.resolve()),
    soltar: vi.fn(),
    mandarComoMensaje: vi.fn(() => 'lo que escribí'),
  }
})

vi.mock('../../state/notchBarra', () => ({ ponerEnBarra: vi.fn() }))

import * as mov from '../../lib/notchMovimientoPanel'
import * as est from '../../state/notchTarjetas'
import { ponerEnBarra } from '../../state/notchBarra'
import NotchTarjeta from './NotchTarjeta.vue'

const NOW = Date.parse('2026-12-15T12:00:00Z')

const sesion: SesionNotch = {
  pane_id: 'pa',
  session_id: 'a',
  titulo: 'Mocks de Produbanco',
  donde: 'PS9 · 1',
  workspace: 'Acme',
  pestana: '1',
  madre: null,
  estado: 'te-toca',
  motivo: 'pregunta',
  preguntas: 1,
  desdeMs: null,
  linea: 'Te toca',
  paso: null,
  hizo: '',
  subagentes: 0,
  last_activity: '2026-12-15T11:58:00Z',
  hue: 40,
  traba: false,
}

const opciones: FormaRespuesta = { tipo: 'opciones', pregunta: '¿Uso el mock nuevo?', opciones: ['Mock nuevo', 'Prod'], otro: true, via: 'dialogo' }

function poner(forma: FormaRespuesta, fase: FaseTarjeta = 'lista', extra: Partial<EstadoTarjeta> = {}) {
  const t: EstadoTarjeta = { sid: 'a', forma, bloques: [], huella: 'h', fase, error: '', borrador: '', idEnvio: null, ...extra }
  est.tarjetas.set('a', t)
  return est.tarjetas.get('a')!
}

/** Deja correr las promesas encadenadas sin tocar los timers (que pueden estar falsos). */
async function microtareas() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

const montar = () => mount(NotchTarjeta, { props: { sesion, now: NOW }, attachTo: document.body })

const opc = (pregunta: string, labels: string[], rec = -1): BloquePregunta => ({
  tipo: 'opciones',
  pregunta,
  opciones: labels.map((label, i) => ({ label, detalle: '', recomendada: i === rec })),
})

enableAutoUnmount(afterEach)

beforeEach(() => {
  est.tarjetas.clear()
  est.pulsarTarjeta.value = null
  m.salidas.length = 0
  vi.clearAllMocks()
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe.each([false, true])('NotchTarjeta (isSoft = %s)', (soft) => {
  beforeEach(() => {
    m.soft = soft
  })

  it('la cabecera lleva el avatar-anillo de la sesión, en te toca', () => {
    poner(opciones)
    const w = montar()
    const av = w.get('.cab .avatar-anillo')
    expect(av.attributes('style')).toContain('width: 16px')
    expect(w.get('.cab .dot').classes()).toContain('avatar-anillo')
  })

  it('la tarjeta lleva data-bloque y data-sid', () => {
    poner(opciones)
    const w = montar()
    expect(w.attributes('data-bloque')).toBeDefined()
    expect(w.attributes('data-sid')).toBe('a')
  })

  it('opciones: un chip por opción y la primera con relleno si nadie recomienda', () => {
    poner(opciones)
    const w = montar()
    const chips = w.findAll('[data-opcion]')
    expect(chips.map((c) => c.text())).toEqual(['Mock nuevo', 'Prod'])
    expect(chips[0].classes()).toContain('rec')
    expect(chips[1].classes()).not.toContain('rec')
  })

  it('opciones de sesión: la recomendada lleva el relleno', () => {
    poner({ ...opciones, via: 'sesion' }, 'lista', { bloques: [opc('¿Uso el mock nuevo?', ['Mock nuevo', 'Prod'], 1)] })
    const w = montar()
    const chips = w.findAll('[data-opcion]')
    expect(chips[1].classes()).toContain('rec')
    expect(chips[0].classes()).not.toContain('rec')
  })

  it('tocar un chip responde con esa opción', async () => {
    poner(opciones)
    const w = montar()
    await w.findAll('[data-opcion]')[1].trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'opcion', i: 1 })
  })

  it('con 4 opciones van apiladas y numeradas', () => {
    poner({ ...opciones, opciones: ['Uno', 'Dos', 'Tres', 'Cuatro'] })
    const w = montar()
    expect(w.find('.opciones').classes()).toContain('apiladas')
    expect(w.findAll('[data-opcion] .n').map((n) => n.text())).toEqual(['1', '2', '3', '4'])
  })

  it('"Responder…" abre el campo; Enter manda el texto y el borrador queda en el estado', async () => {
    const t = poner(opciones)
    const w = montar()
    await w.find('[data-responder]').trigger('click')
    const input = w.find('input')
    await input.setValue('mejor el de staging')
    expect(t.borrador).toBe('mejor el de staging')
    await input.trigger('keydown', { key: 'Enter' })
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'texto', texto: 'mejor el de staging' })
  })

  it('Esc cierra el campo sin mandar', async () => {
    const t = poner(opciones)
    const w = montar()
    await w.find('[data-responder]').trigger('click')
    await w.find('input').setValue('algo')
    await w.find('input').trigger('keydown', { key: 'Escape' })
    expect(w.find('input').exists()).toBe(false)
    expect(t.borrador).toBe('')
    expect(est.responder).not.toHaveBeenCalled()
  })

  it('pasos: "1 de 3" y, tras elegir tres, una sola respuesta agrupada', async () => {
    poner({ ...opciones, via: 'sesion' }, 'lista', {
      bloques: [opc('¿Base?', ['main', 'develop']), opc('¿Tests?', ['Sí', 'No']), opc('¿Push?', ['Ahora', 'Después'])],
    })
    const w = montar()
    expect(w.find('[data-paso]').text()).toBe('1 de 3')
    await w.findAll('[data-opcion]')[0].trigger('click')
    expect(w.find('[data-paso]').text()).toBe('2 de 3')
    await w.findAll('[data-opcion]')[1].trigger('click')
    expect(est.responder).not.toHaveBeenCalled()
    await w.findAll('[data-opcion]')[0].trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'pasos', elegidas: [0, 1, 0] })
  })

  it('formulario de 3 campos: "Enviar" deshabilitado hasta completar los obligatorios', async () => {
    poner({ ...opciones, via: 'sesion' }, 'lista', {
      bloques: [
        {
          tipo: 'formulario',
          titulo: 'Antes de seguir',
          campos: [
            { id: 'base', pregunta: '¿Base?', opciones: [{ label: 'main', detalle: '', recomendada: false }, { label: 'develop', detalle: '', recomendada: false }], texto: false, opcional: false },
            { id: 'nombre', pregunta: '¿Nombre de la rama?', opciones: [], texto: true, opcional: false },
            { id: 'nota', pregunta: '¿Algo más?', opciones: [], texto: true, opcional: true },
          ],
        },
      ],
    })
    const w = montar()
    const enviar = () => w.find('[data-enviar]')
    expect(enviar().attributes('disabled')).toBeDefined()
    await w.find('[data-campo="base"] [data-valor="1"]').trigger('click')
    expect(enviar().attributes('disabled')).toBeDefined()
    await w.find('[data-campo="nombre"] input').setValue('feature/x')
    expect(enviar().attributes('disabled')).toBeUndefined()
    await enviar().trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'formulario', valores: { base: 1, nombre: 'feature/x' } })
  })

  it('permiso que se puede dar: Permitir y No', async () => {
    poner({ tipo: 'permiso', titulo: 'Quiere correr', detalle: 'docker compose restart php', puedePermitir: true, via: 'dialogo' })
    const w = montar()
    expect(w.text()).toContain('docker compose restart php')
    await w.find('[data-permitir]').trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'permiso', accion: 'permitir' })
    await w.find('[data-rechazar]').trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'permiso', accion: 'rechazar' })
  })

  it('permiso sin puedePermitir: no hay "Permitir" y sí "Ver en Colmena"', async () => {
    poner({ tipo: 'permiso', titulo: 'Quiere correr', detalle: 'rm -rf build', puedePermitir: false, via: 'dialogo' })
    const w = montar()
    expect(w.find('[data-permitir]').exists()).toBe(false)
    expect(w.text()).not.toContain('Permitir')
    const ver = w.find('[data-ver-colmena]')
    expect(ver.text()).toBe('Ver en Colmena')
    await ver.trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['a']])
  })

  it('pedido de pestaña: el botón del pedido y "No"', async () => {
    poner({
      tipo: 'pedido',
      pedidoId: 'p1',
      titulo: 'Abrir una pestaña',
      detalle: 'claude en PS9',
      boton: 'Abrir',
      aviso: '',
      enviando: false,
      error: '',
      donde: '',
      ariaAceptar: 'Abrir la pestaña',
      ariaRechazar: 'No abrirla',
    })
    const w = montar()
    await w.find('[data-pedido-aceptar]').trigger('click')
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'pedido', accion: 'aceptar' })
  })

  it('abrir: el motivo y "Abrir en Colmena"', async () => {
    poner({ tipo: 'abrir', motivo: 'Responder en Colmena' })
    const w = montar()
    await w.find('[data-abrir-colmena]').trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['a']])
  })

  it('abrir con varias preguntas: el texto de la primera y "+N más"', () => {
    poner({ tipo: 'abrir', motivo: 'Tiene 3 preguntas', pregunta: '¿Qué base uso?', mas: 2 })
    const w = montar()
    expect(w.find('.pregunta').text()).toBe('¿Qué base uso?')
    expect(w.find('[data-mas]').text()).toBe('+2 más')
    expect(w.find('[data-abrir-colmena]').exists()).toBe(true)
  })

  it('pregunta abierta: el texto y la caja para contestar ya a la vista', async () => {
    poner({ tipo: 'opciones', pregunta: '¿Cómo la llamo?', opciones: [], otro: true, via: 'sesion' })
    const w = montar()
    expect(w.find('.pregunta').text()).toBe('¿Cómo la llamo?')
    expect(w.find('[data-responder]').exists()).toBe(false)
    const input = w.find('input')
    expect(input.exists()).toBe(true)
    await input.setValue('Panal')
    await input.trigger('keydown', { key: 'Enter' })
    expect(est.responder).toHaveBeenCalledWith('a', { tipo: 'texto', texto: 'Panal' })
  })

  it('cargando: un esqueleto', () => {
    poner({ tipo: 'cargando' }, 'cargando')
    expect(montar().find('[data-esqueleto]').exists()).toBe(true)
  })

  it('sin estado todavía: también el esqueleto', () => {
    expect(montar().find('[data-esqueleto]').exists()).toBe(true)
  })

  it('el nombre abre la sesión en Colmena', async () => {
    poner(opciones)
    const w = montar()
    await w.find('[data-titulo]').trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['a']])
  })

  it('enviando: spinner en el botón tocado y los demás deshabilitados', async () => {
    const t = poner(opciones)
    const w = montar()
    await w.findAll('[data-opcion]')[1].trigger('click')
    t.fase = 'enviando'
    await nextTick()
    const chips = w.findAll('[data-opcion]')
    expect(chips[1].find('.spin').exists()).toBe(true)
    expect(chips[0].find('.spin').exists()).toBe(false)
    expect(w.findAll('button.notch-toque:not([data-titulo])').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
  })

  it('en-cola: botones deshabilitados y "En cola"', () => {
    poner(opciones, 'en-cola')
    const w = montar()
    expect(w.find('[data-en-cola]').text()).toBe('En cola')
    expect(w.findAll('[data-opcion]').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    expect(w.classes()).toContain('en-cola')
  })

  it('error: el motivo, "Reintentar" y "Abrir en Colmena"', async () => {
    poner(opciones, 'error', { error: 'La sesión está ocupada' })
    const w = montar()
    expect(w.text()).toContain('La sesión está ocupada')
    await w.find('[data-reintentar]').trigger('click')
    expect(est.reintentar).toHaveBeenCalledWith('a')
    await w.find('[data-abrir-colmena]').trigger('click')
    expect(w.emitted('abrir-sesion')).toEqual([['a']])
  })

  it('no-espera: "Mandarlo como mensaje" pasa el texto a la barra', async () => {
    poner(opciones, 'no-espera', { borrador: 'lo que escribí' })
    const w = montar()
    await w.find('[data-como-mensaje]').trigger('click')
    // Primero sale con su animación; recién después el texto pasa a la barra y la tarjeta se suelta.
    expect(mov.salirTarjeta).toHaveBeenCalledWith(w.element, expect.any(Array), soft)
    expect(est.mandarComoMensaje).not.toHaveBeenCalled()
    m.salidas[0]()
    await flushPromises()
    expect(est.mandarComoMensaje).toHaveBeenCalledWith('a')
    expect(ponerEnBarra).toHaveBeenCalledWith('a', 'lo que escribí')
  })

  it('no-espera: "Descartar" saca la tarjeta y la suelta', async () => {
    poner(opciones, 'no-espera', { borrador: 'x' })
    const w = montar()
    await w.find('[data-descartar]').trigger('click')
    expect(mov.salirTarjeta).toHaveBeenCalledWith(w.element, expect.any(Array), soft)
    m.salidas[0]()
    await flushPromises()
    expect(est.soltar).toHaveBeenCalledWith('a')
  })

  it('no-espera: doble clic en "Mandarlo como mensaje" pasa el texto una sola vez', async () => {
    poner(opciones, 'no-espera', { borrador: 'lo que escribí' })
    const w = montar()
    await w.find('[data-como-mensaje]').trigger('click')
    expect(w.find('[data-como-mensaje]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-descartar]').attributes('disabled')).toBeDefined()
    await w.find('[data-como-mensaje]').trigger('click')
    m.salidas.forEach((r) => r())
    await flushPromises()
    expect(ponerEnBarra).toHaveBeenCalledTimes(1)
    expect(est.mandarComoMensaje).toHaveBeenCalledTimes(1)
  })

  it('no-espera: "Descartar" y después "Mandarlo…" no pierde ni duplica nada', async () => {
    poner(opciones, 'no-espera', { borrador: 'lo que escribí' })
    const w = montar()
    await w.find('[data-descartar]').trigger('click')
    await w.find('[data-como-mensaje]').trigger('click')
    m.salidas.forEach((r) => r())
    await flushPromises()
    expect(est.soltar).toHaveBeenCalledTimes(1)
    expect(est.mandarComoMensaje).not.toHaveBeenCalled()
    expect(ponerEnBarra).not.toHaveBeenCalled()
  })

  it('no-espera: si el panel se cierra durante la salida, el texto igual pasa a la barra', async () => {
    poner(opciones, 'no-espera', { borrador: 'lo que escribí' })
    const w = montar()
    await w.find('[data-como-mensaje]').trigger('click')
    w.unmount()
    await flushPromises()
    expect(ponerEnBarra).toHaveBeenCalledWith('a', 'lo que escribí')
    m.salidas.forEach((r) => r())
    await flushPromises()
    expect(ponerEnBarra).toHaveBeenCalledTimes(1)
  })

  it('los spinners se anuncian como estado', async () => {
    const t = poner({
      tipo: 'pedido',
      pedidoId: 'p1',
      titulo: 'Abrir una pestaña',
      detalle: '',
      boton: 'Abrir',
      aviso: '',
      enviando: false,
      error: '',
      donde: '',
      ariaAceptar: 'Abrir la pestaña',
      ariaRechazar: 'No abrirla',
    })
    const w = montar()
    await w.find('[data-pedido-aceptar]').trigger('click')
    t.fase = 'enviando'
    await nextTick()
    const spin = w.find('.spin')
    expect(spin.attributes('role')).toBe('status')
    expect(spin.attributes('aria-label')).toBe('Enviando')
  })

  it('enviado: "Enviado ✓", a los 900 ms sale y al terminar se suelta', async () => {
    vi.useFakeTimers()
    const t = poner(opciones, 'enviando')
    const w = montar()
    t.fase = 'enviado'
    await microtareas()
    // "Enviado ✓": el tilde es un trazo que se dibuja.
    expect(w.find('[data-fin]').text()).toBe('Enviado')
    const tilde = w.find('[data-fin] svg path').element
    expect(mov.dibujarTilde).toHaveBeenCalledWith(tilde, soft)
    vi.advanceTimersByTime(899)
    expect(mov.salirTarjeta).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(mov.salirTarjeta).toHaveBeenCalledWith(w.element, expect.any(Array), soft)
    expect(est.soltar).not.toHaveBeenCalled()
    m.salidas[0]()
    await microtareas()
    expect(est.soltar).toHaveBeenCalledWith('a')
  })

  it('ya-contestada: "Ya contestada" y sale a los 400 ms', async () => {
    vi.useFakeTimers()
    const t = poner(opciones)
    const w = montar()
    t.fase = 'ya-contestada'
    await microtareas()
    expect(w.find('[data-fin]').text()).toBe('Ya contestada')
    vi.advanceTimersByTime(399)
    expect(mov.salirTarjeta).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(mov.salirTarjeta).toHaveBeenCalledTimes(1)
  })

  it('con el panel cerrado: "Ya contestada" sin fundido y se suelta sin animar la salida (GSAP la sacaría del DOM)', async () => {
    Element.prototype.getClientRects = () => [] as unknown as DOMRectList
    vi.useFakeTimers()
    const t = poner(opciones)
    const w = montar()
    t.fase = 'ya-contestada'
    await microtareas()
    expect(mov.fundirTexto).not.toHaveBeenCalled()
    expect(w.find('[data-fin]').text()).toBe('Ya contestada')
    vi.advanceTimersByTime(400)
    await microtareas()
    expect(mov.salirTarjeta).not.toHaveBeenCalled()
    expect(est.soltar).toHaveBeenCalledWith('a')
  })

  it('si se desmonta en la pausa, no sale ni suelta', async () => {
    vi.useFakeTimers()
    const t = poner(opciones)
    const w = montar()
    t.fase = 'enviado'
    await nextTick()
    w.unmount()
    vi.advanceTimersByTime(2000)
    expect(mov.salirTarjeta).not.toHaveBeenCalled()
  })

  it('todos los botones usan .notch-toque', () => {
    poner(opciones)
    const w = montar()
    expect(w.findAll('button').every((b) => b.classes().includes('notch-toque'))).toBe(true)
  })
})

const getClientRectsOriginal = Element.prototype.getClientRects
afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
})
