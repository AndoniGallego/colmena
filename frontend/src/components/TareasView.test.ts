// @vitest-environment jsdom
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'
import { avisosAccion, enfocarAviso, reiniciarAvisosAccion } from '../state/avisoAccion'
import { ocultos } from '../state/ocultos'

const m = await vi.hoisted(async () => {
  const { reactive: rx } = await import('vue')
  const { vi: v } = await import('vitest')
  return {
    tareas: rx({ data: null as unknown, historial: [] as unknown[], cargando: false, error: '', errorAccion: '', errorForm: '', guardando: false, ocupados: {} as Record<string, boolean>, pinBusy: false, pinError: '', pinBloqueadoHasta: 0 }),
    cargarTareas: v.fn(), alternarPausa: v.fn(), borrar: v.fn(), correr: v.fn(), interruptor: v.fn(async () => true), closeTareas: v.fn(), soltarTareas: v.fn(),
    openTerminal: v.fn(),
  }
})

vi.mock('../state/tareas', () => ({ ...m }))
vi.mock('../state/terminales', () => ({ openTerminal: m.openTerminal }))
vi.mock('../lib/viewport', async () => ({ desktop: (await import('vue')).ref(false) }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon' }) } } }))
vi.mock('./ViewFrame.vue', () => ({ default: { template: '<div><slot name="back" /><slot /></div>' } }))
vi.mock('./TrabajadoresCursor.vue', () => ({ default: { template: '<div class="trab" />' } }))
vi.mock('./TareaForm.vue', () => ({ default: { props: ['open', 'programa'], template: '<div class="form" :data-open="open" />' } }))
vi.mock('./TerminalPinSheet.vue', () => ({ default: { props: ['open'], emits: ['submit', 'close'], template: '<div class="pin" :data-open="open"><button class="pin-ok" @click="$emit(\'submit\', \'1234\')" /></div>' } }))
vi.mock('./ConfirmSheet.vue', () => ({ default: { props: ['open'], emits: ['confirm', 'cancel'], template: '<div class="conf" :data-open="open"><button class="conf-ok" @click="$emit(\'confirm\')" /></div>' } }))

import TareasView from './TareasView.vue'

const ID = 'a'.repeat(32)
const prog = (o: object = {}) => ({ id: ID, nombre: 'Revisar MRs', repo: '/r/a', pedido: 'p', agente: 'claude', modelo: '', cuando: { tipo: 'diaria', hora: '09:00' }, pausada: true, proxima: null, ...o })
const datos = (o: object = {}) => ({ habilitado: false, programas: [prog()], cursor_disponible: true, obreras_disponibles: { cursor: true }, ...o })

beforeEach(() => {
  Object.values(m).forEach((f) => typeof f === 'function' && 'mockClear' in f && (f as ReturnType<typeof vi.fn>).mockClear())
  m.tareas.data = null
  m.tareas.historial = []
  m.tareas.error = ''
  m.tareas.errorAccion = ''
  m.tareas.ocupados = {}
})

describe('TareasView', () => {
  it('carga al abrir y muestra el estado de carga', () => {
    const w = mount(TareasView)
    expect(m.cargarTareas).toHaveBeenCalled()
    expect(w.text()).toContain('Leyendo')
  })

  it('apagado de fábrica: lo dice y prender abre el PIN sin llamar al servidor', async () => {
    m.tareas.data = datos()
    const w = mount(TareasView)
    expect(w.find('[data-test="global"]').text()).toContain('apagadas')
    await w.find('[data-test="interruptor"]').trigger('click')
    expect(w.find('.pin').attributes('data-open')).toBe('true')
    expect(m.interruptor).not.toHaveBeenCalled()
    await w.find('.pin-ok').trigger('click')
    expect(m.interruptor).toHaveBeenCalledWith(true, '1234')
  })

  it('prendido: apagar no pide PIN', async () => {
    m.tareas.data = datos({ habilitado: true })
    const w = mount(TareasView)
    await w.find('[data-test="interruptor"]').trigger('click')
    expect(m.interruptor).toHaveBeenCalledWith(false)
    expect(w.find('.pin').attributes('data-open')).toBe('false')
  })

  it('lista la tarea con su horario y los botones llaman a sus acciones', async () => {
    m.tareas.data = datos()
    const w = mount(TareasView)
    const t = w.find('[data-test="programa"]').text()
    expect(t).toContain('Revisar MRs')
    expect(t).toContain('Todos los días a las 09:00')
    expect(t).toContain('Pausada')
    await w.find('[data-test="correr"]').trigger('click')
    expect(m.correr).toHaveBeenCalled()
    await w.find('[data-test="pausa"]').trigger('click')
    expect(m.alternarPausa).toHaveBeenCalled()
    expect(w.find('[data-test="pausa"]').text()).toContain('Reanudar')
  })

  describe('borrar con deshacer', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      reiniciarAvisosAccion()
      ocultos.value = new Set()
      m.borrar.mockResolvedValue(undefined)
    })
    afterEach(() => {
      vi.useRealTimers()
      reiniciarAvisosAccion()
      ocultos.value = new Set()
    })
    const montarBorrando = async () => {
      m.tareas.data = datos()
      const w = mount(TareasView)
      await w.find('[data-test="borrar"]').trigger('click')
      return w
    }

    it('un toque oculta la tarea y no llama al servidor antes de 5 s', async () => {
      const w = await montarBorrando()
      expect(w.findAll('[data-test="programa"]')).toHaveLength(0)
      expect(avisosAccion[0].texto).toBe('Tarea borrada')
      await vi.advanceTimersByTimeAsync(4999)
      expect(m.borrar).not.toHaveBeenCalled()
    })

    it('al vencer llama una vez a borrar', async () => {
      await montarBorrando()
      await vi.advanceTimersByTimeAsync(5000)
      expect(m.borrar).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(20000)
      expect(m.borrar).toHaveBeenCalledTimes(1)
    })

    it('Deshacer la vuelve a mostrar y nunca llama a borrar', async () => {
      const w = await montarBorrando()
      avisosAccion[0].tocar()
      await w.vm.$nextTick()
      expect(w.findAll('[data-test="programa"]')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(60000)
      expect(m.borrar).not.toHaveBeenCalled()
    })

    it('si borrar falla al vencer, la tarea vuelve y se avisa', async () => {
      m.borrar.mockRejectedValue(new Error('x'))
      const w = await montarBorrando()
      await vi.advanceTimersByTimeAsync(5000)
      await w.vm.$nextTick()
      expect(w.findAll('[data-test="programa"]')).toHaveLength(1)
      expect(avisosAccion.map((a) => a.texto)).toEqual(['No pude borrarlo'])
    })

    it('con 401 no avisa ni la vuelve a mostrar', async () => {
      m.borrar.mockRejectedValue(new ApiError(401, 'no'))
      const w = await montarBorrando()
      await vi.advanceTimersByTimeAsync(5000)
      await w.vm.$nextTick()
      expect(avisosAccion).toHaveLength(0)
      expect(w.findAll('[data-test="programa"]')).toHaveLength(0)
    })

    it('el foco pasa a Deshacer y vuelve al panel al vencer', async () => {
      const w = mount(TareasView, { attachTo: document.body })
      m.tareas.data = datos()
      await w.vm.$nextTick()
      await w.find('[data-test="borrar"]').trigger('click')
      expect(enfocarAviso.value).toBe(avisosAccion[0].id)
      await vi.advanceTimersByTimeAsync(5000)
      expect(document.activeElement).not.toBe(document.body)
      w.unmount()
    })
  })

  it('Nueva y Editar abren el formulario', async () => {
    m.tareas.data = datos()
    const w = mount(TareasView)
    expect(w.find('.form').attributes('data-open')).toBe('false')
    await w.find('[data-test="nueva"]').trigger('click')
    expect(w.find('.form').attributes('data-open')).toBe('true')
  })

  it('historial: icono por estado, motivo y link a la sesión', async () => {
    m.tareas.data = datos()
    m.tareas.historial = [
      { id: 'c1', programa_id: ID, nombre: 'Revisar MRs', previsto: 1, inicio: 1, estado: 'ok', motivo: '', agente: 'claude', manual: true, pane_id: 'w1:p2' },
      { id: 'c2', programa_id: ID, nombre: 'Revisar MRs', previsto: 1, inicio: null, estado: 'salteada', motivo: 'la notebook estaba apagada o suspendida', agente: 'claude', manual: false, pane_id: '' },
    ]
    const w = mount(TareasView)
    const filas = w.findAll('[data-test="corrida"]')
    expect(filas).toHaveLength(2)
    expect(filas[1].text()).toContain('la notebook estaba apagada')
    expect(filas[0].find('[data-test="sesion"]').exists()).toBe(true)
    expect(filas[1].find('[data-test="sesion"]').exists()).toBe(false)
    await filas[0].find('[data-test="sesion"]').trigger('click')
    expect(m.openTerminal).toHaveBeenCalledWith('w1:p2')
  })

  it('avisa si hay tareas de Cursor y Cursor no está', () => {
    m.tareas.data = datos({ obreras_disponibles: { cursor: false }, programas: [prog({ agente: 'cursor' })] })
    const w = mount(TareasView)
    expect(w.find('[data-test="sin-cursor"]').exists()).toBe(true)
  })

  it('avisa con el nombre de la Obrera elegida si no está disponible', () => {
    m.tareas.data = datos({ obreras_disponibles: { cursor: true, codex: false }, programas: [prog({ agente: 'codex' })] })
    const w = mount(TareasView)
    expect(w.find('[data-test="sin-cursor"]').text()).toContain('Obrera Codex')
    expect(w.text()).toContain('Obrera Codex')
  })

  it('el aviso va en singular con una Obrera y en plural con varias', () => {
    m.tareas.data = datos({ obreras_disponibles: { cursor: false, codex: false }, programas: [prog({ agente: 'codex' }), prog({ id: 'b'.repeat(32), agente: 'cursor' })] })
    expect(mount(TareasView).find('[data-test="sin-cursor"]').text()).toMatch(/Obrera Codex, Obrera Cursor no están disponibles/)
    m.tareas.data = datos({ obreras_disponibles: { cursor: true, codex: false }, programas: [prog({ agente: 'codex' })] })
    expect(mount(TareasView).find('[data-test="sin-cursor"]').text()).toMatch(/Obrera Codex no está disponible/)
  })

  it('con Cursor disponible monta los trabajadores de Cursor', () => {
    m.tareas.data = datos()
    expect(mount(TareasView).find('.trab').exists()).toBe(true)
    m.tareas.data = datos({ obreras_disponibles: { cursor: false } })
    expect(mount(TareasView).find('.trab').exists()).toBe(false)
  })

  it('el título de los trabajadores de Cursor aparece una sola vez', () => {
    m.tareas.data = datos()
    const txt = mount(TareasView).text()
    expect(txt.match(/Obreras de fondo/g)).toHaveLength(1)
  })

  it('vacío: dice que no hay tareas', () => {
    m.tareas.data = datos({ programas: [] })
    expect(mount(TareasView).find('[data-test="vacio"]').exists()).toBe(true)
  })
})
