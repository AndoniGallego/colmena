// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import AvisoAccion from './AvisoAccion.vue'
import { avisarAccion, reiniciarAvisosAccion } from '../state/avisoAccion'

const montar = () => mount(AvisoAccion, { global: { stubs: { Teleport: true } } })

beforeEach(() => {
  vi.useFakeTimers()
  reiniciarAvisosAccion()
})
afterEach(() => {
  reiniciarAvisosAccion()
  vi.useRealTimers()
})

describe('AvisoAccion', () => {
  it('anuncia con role status y aria-live polite', async () => {
    const w = montar()
    avisarAccion({ texto: 'Nota borrada', accion: { label: 'Deshacer', hacer: () => {} } })
    await nextTick()
    const region = w.find('[role="status"]')
    expect(region.exists()).toBe(true)
    expect(region.attributes('aria-live')).toBe('polite')
    expect(region.text()).toContain('Nota borrada')
    expect(region.find('button').exists()).toBe(false)
    expect(w.find('button').element.closest('[aria-live]')).toBeNull()
  })

  it('con el puntero encima se pausa y al salir retoma lo que quedaba', async () => {
    const alVencer = vi.fn()
    const w = montar()
    avisarAccion({ texto: 'x', accion: { label: 'Deshacer', hacer: () => {} }, alVencer })
    await nextTick()
    vi.advanceTimersByTime(3000)
    await w.find('.aviso-accion').trigger('pointerenter')
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    await w.find('.aviso-accion').trigger('pointerleave')
    vi.advanceTimersByTime(2000)
    expect(alVencer).toHaveBeenCalledTimes(1)
  })

  it('con el foco dentro se pausa y al salir retoma', async () => {
    const alVencer = vi.fn()
    const w = montar()
    avisarAccion({ texto: 'x', accion: { label: 'Deshacer', hacer: () => {} }, alVencer })
    await nextTick()
    await w.find('.aviso-accion').trigger('focusin')
    vi.advanceTimersByTime(60000)
    expect(alVencer).not.toHaveBeenCalled()
    await w.find('.aviso-accion').trigger('focusout')
    vi.advanceTimersByTime(5000)
    expect(alVencer).toHaveBeenCalledTimes(1)
  })

  it('con enfocar, el foco va al botón; al irse el aviso vuelve a donde se pidió', async () => {
    const destino = document.createElement('button')
    document.body.appendChild(destino)
    const w = mount(AvisoAccion, { attachTo: document.body, global: { stubs: { Teleport: true } } })
    avisarAccion({ texto: 'x', accion: { label: 'Deshacer', hacer: () => {} }, enfocar: true, devolverFoco: () => destino.focus() })
    await nextTick()
    await nextTick()
    expect(document.activeElement?.className).toContain('aviso-accion-btn')
    await w.find('button.aviso-accion-btn').trigger('click')
    expect(document.activeElement).toBe(destino)
    w.unmount()
    destino.remove()
  })

  it('el botón ejecuta la acción y quita el aviso', async () => {
    const hacer = vi.fn()
    const w = montar()
    avisarAccion({ texto: 'x', accion: { label: 'Deshacer', hacer } })
    await nextTick()
    await w.find('button.aviso-accion-btn').trigger('click')
    expect(hacer).toHaveBeenCalledTimes(1)
    expect(w.findAll('.aviso-accion')).toHaveLength(0)
  })

  it('sin acción no hay botón, y el botón mide 44 px de alto', async () => {
    const w = montar()
    avisarAccion({ texto: 'solo texto' })
    await nextTick()
    expect(w.find('button').exists()).toBe(false)
    const src = readFileSync('src/components/AvisoAccion.vue', 'utf8')
    expect(src).toMatch(/min-height:\s*44px/)
  })
})
