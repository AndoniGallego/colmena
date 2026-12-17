// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { SesionNotch } from '../../lib/notchCeldas'
import en from '../../i18n/en/notch'
import es from '../../i18n/es/notch'

vi.hoisted(() => {
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

const stub = vi.hoisted(() => (name: string, props: string[], marca: string) => ({
  default: { name, props, template: `<div data-parte="${marca}" />` },
}))
vi.mock('./NotchTeToca.vue', () => stub('NotchTeToca', ['sesiones', 'now'], 'tetoca'))
vi.mock('./NotchTrabajando.vue', () => stub('NotchTrabajando', ['sesiones', 'now'], 'trabajando'))
vi.mock('./NotchHoy.vue', () => stub('NotchHoy', [], 'hoy'))

import NotchPanel from './NotchPanel.vue'

const NOW = Date.parse('2026-12-15T12:00:00Z')

function s(id: string, estado: SesionNotch['estado'], over: Partial<SesionNotch> = {}): SesionNotch {
  return {
    pane_id: 'p' + id,
    session_id: id,
    titulo: 't-' + id,
    donde: 'Acme · 1',
    workspace: 'Acme',
    pestana: '1',
    madre: null,
    estado,
    motivo: null,
    preguntas: 0,
    desdeMs: null,
    linea: 'linea',
    paso: null,
    hizo: '',
    subagentes: 0,
    last_activity: null,
    hue: 120,
    traba: false,
    ...over,
  }
}

const montar = (sesiones: SesionNotch[], sinConexion = false) => mount(NotchPanel, { props: { sesiones, now: NOW, sinConexion } })

describe('NotchPanel', () => {
  // Spec 5 (estados): sin conexión con la notebook, el panel muestra lo último conocido atenuado.
  it('sin conexión, lo último conocido queda atenuado; con conexión, no', () => {
    expect(montar([s('a', 'te-toca')], true).find('.panel').classes()).toContain('sin-conexion')
    expect(montar([s('a', 'te-toca')]).find('.panel').classes()).not.toContain('sin-conexion')
  })

  // Decisión de Ando (T13): una sola fila arriba; la cabecera vive en la cara de la pastilla (NotchApp).
  it('compone Te toca → Trabajando → Hoy, sin una cabecera repetida', () => {
    const w = montar([s('a', 'te-toca'), s('b', 'trabajando')])
    expect(w.findAll('[data-parte]').map((e) => e.attributes('data-parte'))).toEqual(['tetoca', 'trabajando', 'hoy'])
  })

  it('Te toca y Trabajando reciben todas las sesiones (Te toca elige las suyas y retiene las respondidas)', () => {
    const todas = [s('a', 'te-toca', { desdeMs: 20 }), s('b', 'trabajando'), s('c', 'te-toca', { desdeMs: 10 })]
    const w = montar(todas)
    expect(w.getComponent({ name: 'NotchTeToca' }).props('sesiones')).toEqual(todas)
    expect(w.getComponent({ name: 'NotchTrabajando' }).props('sesiones')).toEqual(todas)
  })

  // La última tarjeta respondida pasa a trabajando: si el panel desmontara Te toca se perdería "Enviado ✓" y su salida.
  it('al responder la única te-toca, Te toca sigue montada con la sesión', async () => {
    const w = montar([s('a', 'te-toca')])
    const antes = w.getComponent({ name: 'NotchTeToca' })
    await w.setProps({ sesiones: [s('a', 'trabajando')] })
    const despues = w.getComponent({ name: 'NotchTeToca' })
    expect(despues.vm).toBe(antes.vm)
    expect((despues.props('sesiones') as SesionNotch[]).map((x) => x.session_id)).toEqual(['a'])
  })

  it('los eventos de las secciones suben', () => {
    const w = montar([s('a', 'te-toca')])
    w.getComponent({ name: 'NotchTrabajando' }).vm.$emit('abrir-sesion', 'b')
    w.getComponent({ name: 'NotchTeToca' }).vm.$emit('abrir-sesion', 'a')
    expect(w.emitted('abrir-sesion')).toEqual([['b'], ['a']])
  })

  it('no hay Alerts, ni avisos, ni pie de ayuda', () => {
    const w = montar([s('a', 'te-toca')])
    expect(w.text()).not.toMatch(/Alerts|Avisos|Tocá una sesión/)
    for (const cat of [es, en]) {
      const panel = cat.notch.panel as Record<string, unknown>
      for (const k of ['pie', 'avisos', 'ocultarAvisos', 'sinAvisos', 'verMas', 'otras', 'trabajando', 'termino', 'ocultar']) expect(panel[k], k).toBeUndefined()
    }
  })
})
