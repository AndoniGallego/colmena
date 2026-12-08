// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NotchReunionBarra from './NotchReunionBarra.vue'

type Props = InstanceType<typeof NotchReunionBarra>['$props']
const base: Props = {
  estado: 'escuchando',
  etiqueta: 'Escuchando',
  claseEstado: 'escuchando',
  inicio: null,
  enCurso: true,
  puedeTerminar: true,
  llena: false,
  guardable: true,
  achicable: true,
  achicada: false,
}
const montar = (p: Partial<Props> = {}) => mount(NotchReunionBarra, { props: { ...base, ...p } })
const btn = (w: ReturnType<typeof montar>, label: string) => w.find(`button[aria-label="${label}"]`)

afterEach(() => vi.useRealTimers())

describe('NotchReunionBarra', () => {
  it('una sola barra: puntito, título y cuatro botones de ícono con nombre y tooltip', () => {
    const w = montar()
    expect(w.find('header.barra').exists()).toBe(true)
    expect(w.find('.punto').exists()).toBe(true)
    expect(w.find('h3').text()).toBe('Reunión')
    const botones = w.findAll('.botones button')
    expect(botones.map((b) => b.attributes('aria-label'))).toEqual(['Pausar', 'Terminar', 'Achicar', 'Guardar en la Piquera'])
    for (const b of botones) {
      expect(b.attributes('title')).toBe(b.attributes('aria-label'))
      expect(b.find('svg').exists()).toBe(true)
    }
  })

  it('no muestra el contador de detecciones', () => {
    expect(montar().text()).not.toMatch(/\d+\/\d+/)
  })

  it('con el inicio muestra el tiempo transcurrido y lo actualiza cada segundo', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 26, 10, 0, 0))
    const inicio = Date.now() / 1000 - 754
    const w = montar({ inicio })
    expect(w.find('.tiempo').text()).toBe('12:34')
    vi.advanceTimersByTime(1000)
    await w.vm.$nextTick()
    expect(w.find('.tiempo').text()).toBe('12:35')
    w.unmount()
  })

  it('sin inicio (back viejo) no hay tiempo', () => {
    expect(montar().find('.tiempo').exists()).toBe(false)
  })

  it('pausada ofrece Seguir', async () => {
    const w = montar({ estado: 'pausada', etiqueta: 'Pausada', claseEstado: 'pausada' })
    await btn(w, 'Seguir').trigger('click')
    expect(w.emitted('seguir')).toHaveLength(1)
    expect(w.text()).toContain('Pausada')
  })

  it('Pausar solo se puede escuchando', async () => {
    const w = montar()
    await btn(w, 'Pausar').trigger('click')
    expect(w.emitted('pausar')).toHaveLength(1)
    expect(btn(montar({ estado: 'sin_pc' }), 'Pausar').attributes('disabled')).toBeDefined()
  })

  it('Terminar pide un segundo toque: el primero muestra ¿Terminar?', async () => {
    const w = montar()
    await btn(w, 'Terminar').trigger('click')
    expect(w.emitted('terminar')).toBeUndefined()
    const confirmar = btn(w, 'Confirmar terminar')
    expect(confirmar.text()).toBe('¿Terminar?')
    await confirmar.trigger('click')
    expect(w.emitted('terminar')).toHaveLength(1)
  })

  it('la confirmación de Terminar vuelve sola a los 3 s', async () => {
    vi.useFakeTimers()
    const w = montar()
    await btn(w, 'Terminar').trigger('click')
    vi.advanceTimersByTime(3000)
    await w.vm.$nextTick()
    expect(btn(w, 'Terminar').exists()).toBe(true)
    expect(w.emitted('terminar')).toBeUndefined()
  })

  it('con la reunión llena Terminar va de un toque', async () => {
    const w = montar({ estado: 'llena', llena: true })
    await btn(w, 'Terminar').trigger('click')
    expect(w.emitted('terminar')).toHaveLength(1)
  })

  it('achicar y guardar avisan; achicada el botón pasa a Agrandar', async () => {
    const w = montar()
    await btn(w, 'Achicar').trigger('click')
    await btn(w, 'Guardar en la Piquera').trigger('click')
    expect(w.emitted('achicar')).toHaveLength(1)
    expect(w.emitted('al-notch')).toHaveLength(1)
    expect(btn(montar({ achicada: true }), 'Agrandar').exists()).toBe(true)
  })

  it('sin el comando (app vieja) no hay Achicar, y sin marco no hay Guardar', () => {
    const w = montar({ achicable: false, guardable: false })
    expect(btn(w, 'Achicar').exists()).toBe(false)
    expect(btn(w, 'Guardar en la Piquera').exists()).toBe(false)
  })

  it('sin reunión en curso no hay controles', () => {
    expect(montar({ enCurso: false, estado: 'guardada' }).find('.botones').exists()).toBe(false)
  })
})
