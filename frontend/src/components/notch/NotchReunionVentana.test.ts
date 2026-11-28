// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../motion', async () => {
  const { gsap } = await import('gsap')
  return { gsap, isSoft: () => true, useGsap: () => ({ run: <T>(fn: () => T) => fn() }) }
})
vi.mock('../../state/reunion', async () => {
  const { ref } = await import('vue')
  return { reunion: ref({ lector: 'escuchando' }), cargarEstado: vi.fn(async () => undefined), fijarEnVentana: vi.fn() }
})
vi.mock('../../state/app', async () => {
  const { ref } = await import('vue')
  return { auth: ref('ready') }
})
vi.mock('./NotchReunion.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      name: 'NotchReunion',
      props: ['ventana', 'sinMarco', 'achicable', 'achicada'],
      emits: ['al-notch', 'achicar'],
      setup: (_p, { emit }) => () =>
        h('div', [
          h('button', { class: 'pedir', onClick: () => emit('al-notch') }, 'al notch'),
          h('button', { class: 'achicar', onClick: () => emit('achicar') }, 'achicar'),
        ]),
    }),
  }
})
vi.mock('./NotchLogin.vue', () => ({ default: { render: () => null } }))

import NotchReunionVentana from './NotchReunionVentana.vue'
import { ALTO_ACHICADO } from '../../lib/reunionBarra'

type Oyente = (e: unknown) => void
let oyentes: Record<string, Oyente>
let invoke: ReturnType<typeof vi.fn>

function montar() {
  return mount(NotchReunionVentana, { attachTo: document.body })
}
const tarjeta = (w: ReturnType<typeof montar>) => w.find('.ventana').element as HTMLElement

beforeEach(() => {
  oyentes = {}
  invoke = vi.fn(async (cmd: string) => (cmd === 'reunion_estado' ? 'escuchando' : undefined))
  ;(window as unknown as { __TAURI__?: unknown }).__TAURI__ = {
    core: { invoke },
    event: {
      listen: vi.fn(async (ev: string, cb: Oyente) => {
        oyentes[ev] = cb
        return () => undefined
      }),
    },
  }
})
afterEach(() => {
  vi.useRealTimers()
  window.history.replaceState(null, '', '/')
  delete (window as unknown as { __TAURI__?: unknown }).__TAURI__
  document.body.innerHTML = ''
})

describe('NotchReunionVentana: guardar en el notch', () => {
  it('al pedirlo, la tarjeta se va y le pide a la app guardarla sin animar con menos movimiento', async () => {
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('reunion_al_notch', { animar: false })
    expect(tarjeta(w).style.opacity).toBe('0')
    w.unmount()
  })

  it('si la app no puede (versión vieja), la tarjeta vuelve a verse', async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'reunion_al_notch') throw new Error('no existe')
      return undefined
    })
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(tarjeta(w).style.opacity).not.toBe('0')
    w.unmount()
  })

  it('al salir del notch la tarjeta vuelve sin transform ni opacity en línea', async () => {
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    oyentes['reunion-vuelo']!({ payload: 'sale' })
    await flushPromises()
    expect(tarjeta(w).style.opacity).toBe('')
    expect(tarjeta(w).style.transform).toBe('')
    w.unmount()
  })

  it('si se ve y no llega el aviso de salida, vuelve sola a verse', async () => {
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    vi.useFakeTimers()
    window.dispatchEvent(new Event('focus'))
    vi.advanceTimersByTime(399)
    expect(tarjeta(w).style.opacity).toBe('0')
    vi.advanceTimersByTime(1)
    expect(tarjeta(w).style.opacity).toBe('')
    w.unmount()
  })
})

describe('NotchReunionVentana: con la abejita', () => {
  const conModo = (modo: string) =>
    invoke.mockImplementation(async (cmd: string) => (cmd === 'reunion_al_notch' ? modo : undefined))
  const punto = (w: ReturnType<typeof montar>) => w.find('.punto-miel').element as HTMLElement

  it('la tarjeta se cierra en un punto de miel que queda a la vista para la abejita', async () => {
    conModo('abeja')
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(tarjeta(w).style.opacity).toBe('0')
    expect(punto(w).style.opacity).toBe('1')
    w.unmount()
  })

  it('con abre, la tarjeta se abre desde el punto y el punto se apaga', async () => {
    conModo('abeja')
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    oyentes['reunion-vuelo']!({ payload: 'abre' })
    await flushPromises()
    expect(tarjeta(w).style.opacity).toBe('')
    expect(tarjeta(w).style.transform).toBe('')
    expect(punto(w).style.opacity).toBe('0')
    w.unmount()
  })

  it('directo (sin animar) solo se oculta, sin punto; con aparece se ve entera', async () => {
    conModo('directo')
    const w = montar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(tarjeta(w).style.opacity).toBe('0')
    expect(punto(w).style.opacity).not.toBe('1')
    oyentes['reunion-vuelo']!({ payload: 'aparece' })
    await flushPromises()
    expect(tarjeta(w).style.opacity).toBe('')
    w.unmount()
  })
})

describe('NotchReunionVentana: app vieja', () => {
  it('en la ventana nueva (sin marco) se pone transparente y ofrece guardarla', () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0')
    const w = montar()
    expect(document.documentElement.classList.contains('reunion-sin-marco')).toBe(true)
    expect(w.getComponent({ name: 'NotchReunion' }).props('sinMarco')).toBe(true)
    expect(w.find('.ventana').classes()).toContain('sin-marco')
    w.unmount()
    expect(document.documentElement.classList.contains('reunion-sin-marco')).toBe(false)
  })

  it('en la ventana de una app vieja no se pone transparente ni ofrece guardarla', () => {
    window.history.replaceState(null, '', '/notch?vista=reunion')
    const w = montar()
    expect(document.documentElement.classList.contains('reunion-sin-marco')).toBe(false)
    expect(w.getComponent({ name: 'NotchReunion' }).props('sinMarco')).toBe(false)
    expect(w.find('.ventana').classes()).not.toContain('sin-marco')
    w.unmount()
  })
})

describe('NotchReunionVentana: achicar', () => {
  const llamadas = () => invoke.mock.calls.filter((c) => c[0] === 'reunion_achicar')
  const hijo = (w: ReturnType<typeof montar>) => w.getComponent({ name: 'NotchReunion' })

  it('sin achica=1 (app vieja, sin el comando) no se puede achicar ni llama a la app', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0')
    const w = montar()
    await flushPromises()
    expect(hijo(w).props('achicable')).toBe(false)
    expect(llamadas()).toEqual([])
    w.unmount()
  })

  it('al montarse pide volver al alto abierto por si se recargó achicada', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0&achica=1')
    const w = montar()
    await flushPromises()
    expect(hijo(w).props('achicable')).toBe(true)
    expect(llamadas()).toEqual([['reunion_achicar', { achicada: false }]])
    w.unmount()
  })

  it('achicar recorta la tarjeta y deja la ventana con el alto de la barra y una línea', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0&achica=1')
    const w = montar()
    await flushPromises()
    invoke.mockClear()
    await w.find('.achicar').trigger('click')
    await flushPromises()
    expect(llamadas()).toEqual([['reunion_achicar', { achicada: true, alto: ALTO_ACHICADO }]])
    expect(hijo(w).props('achicada')).toBe(true)
    expect(w.find('.ventana').classes()).toContain('achicada')
    w.unmount()
  })

  it('agrandar primero vuelve la ventana a su alto y después muestra la lista', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0&achica=1')
    const w = montar()
    await flushPromises()
    await w.find('.achicar').trigger('click')
    await flushPromises()
    invoke.mockClear()
    await w.find('.achicar').trigger('click')
    await flushPromises()
    expect(llamadas()).toEqual([['reunion_achicar', { achicada: false }]])
    expect(hijo(w).props('achicada')).toBe(true)
    window.dispatchEvent(new Event('resize'))
    await flushPromises()
    expect(hijo(w).props('achicada')).toBe(false)
    expect(w.find('.ventana').classes()).not.toContain('achicada')
    expect(tarjeta(w).style.clipPath).toBe('')
    w.unmount()
  })

  it('si la app no pudo achicarla, la tarjeta queda abierta y entera', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0&achica=1')
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'reunion_achicar') throw new Error('no')
      return cmd === 'reunion_estado' ? 'escuchando' : undefined
    })
    const w = montar()
    await flushPromises()
    await w.find('.achicar').trigger('click')
    await flushPromises()
    expect(hijo(w).props('achicada')).toBe(false)
    expect(tarjeta(w).style.clipPath).toBe('')
    w.unmount()
  })

  it('mientras se achica no se puede guardar en el notch (no se cruzan las animaciones)', async () => {
    window.history.replaceState(null, '', '/notch?vista=reunion&marco=0&achica=1')
    let soltar: () => void = () => undefined
    invoke.mockImplementation((cmd: string, args?: { achicada?: boolean }) => {
      if (cmd === 'reunion_achicar' && args?.achicada) return new Promise<void>((r) => (soltar = r))
      return Promise.resolve(cmd === 'reunion_estado' ? 'escuchando' : undefined)
    })
    const w = montar()
    await flushPromises()
    await w.find('.achicar').trigger('click')
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(invoke.mock.calls.some((c) => c[0] === 'reunion_al_notch')).toBe(false)
    soltar()
    await flushPromises()
    await w.find('.pedir').trigger('click')
    await flushPromises()
    expect(invoke.mock.calls.some((c) => c[0] === 'reunion_al_notch')).toBe(true)
    w.unmount()
  })
})
