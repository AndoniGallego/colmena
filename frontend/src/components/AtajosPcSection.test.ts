// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { cambiarAtajoPc, cargarAtajosPc } = vi.hoisted(() => ({ cambiarAtajoPc: vi.fn(), cargarAtajosPc: vi.fn() }))
vi.mock('../state/atajosPc', async (orig) => {
  const { ref: r } = await import('vue')
  return { ...(await orig<typeof import('../state/atajosPc')>()), atajosPc: r({ conectada: false, atajos: null }), cambiarAtajoPc, cargarAtajosPc }
})
vi.mock('../lib/viewport', async () => ({ desktop: (await import('vue')).ref(true) }))

import AtajosPcSection from './AtajosPcSection.vue'
import { atajosPc } from '../state/atajosPc'
import { capturandoAtajo, soltarCaptura, tomarCaptura } from '../state/atajosEstado'
import { i18n } from '../i18n'

i18n.global.locale.value = 'es'

const fila = (accion: string, atajo: string, defecto: string, ocupado = false) => ({ accion, atajo, defecto, ocupado })
const FILAS = () => [
  fila('notas', 'Ctrl+Alt+N', 'Ctrl+Alt+N'),
  fila('notch', 'Ctrl+Alt+M', 'Ctrl+Alt+M'),
  fila('colmena', 'Ctrl+Alt+C', 'Ctrl+Alt+C'),
  fila('guia', 'Ctrl+Alt+G', 'Ctrl+Alt+G'),
]
const poner = (v: unknown) => {
  ;(atajosPc as unknown as { value: unknown }).value = v
}
const tecla = (o: { code: string; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; metaKey?: boolean; key?: string }) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: o.key ?? o.code, ...o }))

beforeEach(() => {
  cambiarAtajoPc.mockReset()
  cargarAtajosPc.mockReset()
  capturandoAtajo.value = false
  poner({ conectada: true, atajos: FILAS() })
})

const montar = () => mount(AtajosPcSection, { attachTo: document.body })
const botonCambiar = (w: ReturnType<typeof montar>, accion: string) => w.find(`button[data-atajo="${accion}"]`)

describe('AtajosPcSection', () => {
  it('al montar pide el estado', () => {
    montar()
    expect(cargarAtajosPc).toHaveBeenCalledTimes(1)
  })

  it('muestra las cuatro acciones con su combinación', () => {
    const w = montar()
    const filas = w.findAll('li.atajo')
    expect(filas).toHaveLength(4)
    expect(w.text()).toContain('App de Windows')
    expect(filas[0].text()).toContain('Notas')
    expect(filas[0].findAll('kbd').map((k) => k.text())).toEqual(['Ctrl', 'Alt', 'N'])
    expect(filas[2].text()).toContain('Abrir Colmena')
    expect(filas[3].text()).toContain('Exploradora')
  })

  it('Space y flechas se muestran como teclas legibles', () => {
    const f = FILAS()
    f[0].atajo = 'Ctrl+Shift+Space'
    f[1].atajo = 'Ctrl+Alt+ArrowUp'
    poner({ conectada: true, atajos: f })
    const filas = montar().findAll('li.atajo')
    expect(filas[0].findAll('kbd').map((k) => k.text())).toEqual(['Ctrl', 'Shift', 'Espacio'])
    expect(filas[1].findAll('kbd').map((k) => k.text())).toEqual(['Ctrl', 'Alt', '↑'])
  })

  it('sin PC: aviso y Cambiar deshabilitado, con las últimas combinaciones', () => {
    poner({ conectada: false, atajos: FILAS() })
    const w = montar()
    expect(w.text()).toContain('Abrí Colmena en la PC para cambiarlos')
    expect(w.findAll('li.atajo')).toHaveLength(4)
    expect(botonCambiar(w, 'notas').attributes('disabled')).toBeDefined()
  })

  it('con PC no hay aviso y Cambiar anda', () => {
    const w = montar()
    expect(w.text()).not.toContain('Abrí Colmena en la PC')
    expect(botonCambiar(w, 'notas').attributes('disabled')).toBeUndefined()
  })

  it('sin informe: solo el aviso', () => {
    poner({ conectada: false, atajos: null })
    const w = montar()
    expect(w.text()).toContain('Abrí Colmena en la PC para cambiarlos')
    expect(w.findAll('li.atajo')).toHaveLength(0)
  })

  it('marca lo que usa otro programa', () => {
    const f = FILAS()
    f[1].ocupado = true
    poner({ conectada: true, atajos: f })
    const filas = montar().findAll('li.atajo')
    expect(filas[1].text()).toContain('Lo usa otro programa')
    expect(filas[0].text()).not.toContain('Lo usa otro programa')
  })

  it('Volver al original aparece solo si cambió y manda el defecto', async () => {
    const f = FILAS()
    f[0].atajo = 'Ctrl+Alt+K'
    poner({ conectada: true, atajos: f })
    cambiarAtajoPc.mockResolvedValue(null)
    const filas = montar().findAll('li.atajo')
    const volver = filas[0].findAll('button').filter((b) => b.text() === 'Volver al original')
    expect(volver).toHaveLength(1)
    expect(filas[1].findAll('button').some((b) => b.text() === 'Volver al original')).toBe(false)
    await volver[0].trigger('click')
    expect(cambiarAtajoPc).toHaveBeenCalledWith('notas', 'Ctrl+Alt+N')
  })

  it('captura una combinación válida y la manda', async () => {
    cambiarAtajoPc.mockResolvedValue(null)
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    expect(capturandoAtajo.value).toBe(true)
    expect(w.text()).toContain('Apretá la combinación nueva')
    tecla({ code: 'KeyK', ctrlKey: true, altKey: true })
    await flushPromises()
    expect(cambiarAtajoPc).toHaveBeenCalledWith('notas', 'Ctrl+Alt+K')
    expect(capturandoAtajo.value).toBe(false)
  })

  it('Esc cancela sin pedido', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'Escape', key: 'Escape' })
    await flushPromises()
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
    expect(capturandoAtajo.value).toBe(false)
  })

  it('un modificador solo sigue esperando', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'ControlLeft', ctrlKey: true })
    await flushPromises()
    expect(capturandoAtajo.value).toBe(true)
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
  })

  it('la misma combinación no manda nada', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'KeyN', ctrlKey: true, altKey: true })
    await flushPromises()
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
    expect(capturandoAtajo.value).toBe(false)
  })

  it('AltGr muestra Esa combinación no sirve sin llamar a la API', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'KeyQ', ctrlKey: true, altKey: true })
    await flushPromises()
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toBe('Esa combinación no sirve')
  })

  it('una combinación que ya tiene otra acción lo dice sin llamar a la API', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'KeyG', ctrlKey: true, altKey: true })
    await flushPromises()
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toBe('Ya lo usa Exploradora')
  })

  it('el error de la PC queda en la fila', async () => {
    cambiarAtajoPc.mockResolvedValue('Lo usa otro programa: queda Ctrl+Alt+N')
    const w = montar()
    await botonCambiar(w, 'notch').trigger('click')
    tecla({ code: 'KeyK', ctrlKey: true, altKey: true })
    await flushPromises()
    const filas = w.findAll('li.atajo')
    expect(filas[1].find('[role="alert"]').text()).toBe('Lo usa otro programa: queda Ctrl+Alt+N')
    expect(filas[0].find('[role="alert"]').exists()).toBe(false)
  })

  it('al desmontar suelta la captura', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    w.unmount()
    expect(capturandoAtajo.value).toBe(false)
  })

  it('al empezar cancela la captura de los atajos web', async () => {
    const cancelarWeb = vi.fn()
    tomarCaptura(cancelarWeb)
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    expect(cancelarWeb).toHaveBeenCalledTimes(1)
    soltarCaptura(cancelarWeb)
  })

  it('al soltar no pisa la bandera de una captura web que empezó después', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tomarCaptura(vi.fn())
    capturandoAtajo.value = true
    w.unmount()
    expect(capturandoAtajo.value).toBe(true)
    capturandoAtajo.value = false
  })

  it('una captura nueva de la web cancela la de la PC', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    const cancelarWeb = vi.fn()
    tomarCaptura(cancelarWeb)
    await flushPromises()
    expect(w.text()).not.toContain('Apretá la combinación nueva')
    soltarCaptura(cancelarWeb)
  })

  it('ignora la repetición y la composición mientras captura', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyK', key: 'k', ctrlKey: true, altKey: true, repeat: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyK', key: 'k', ctrlKey: true, altKey: true, isComposing: true }))
    await flushPromises()
    expect(cambiarAtajoPc).not.toHaveBeenCalled()
    expect(capturandoAtajo.value).toBe(true)
  })

  it('al cancelar con Esc devuelve el foco al botón Cambiar', async () => {
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'Escape', key: 'Escape' })
    await flushPromises()
    expect(document.activeElement).toBe(botonCambiar(w, 'notas').element)
  })

  it('al terminar un cambio devuelve el foco al botón Cambiar', async () => {
    cambiarAtajoPc.mockResolvedValue(null)
    const w = montar()
    await botonCambiar(w, 'notch').trigger('click')
    tecla({ code: 'KeyK', ctrlKey: true, altKey: true })
    await flushPromises()
    expect(document.activeElement).toBe(botonCambiar(w, 'notch').element)
  })

  it('Volver al original dice de qué acción es', () => {
    const f = FILAS()
    f[0].atajo = 'Ctrl+Alt+K'
    poner({ conectada: true, atajos: f })
    const w = montar()
    const volver = w.findAll('li.atajo')[0].findAll('button').find((b) => b.text() === 'Volver al original')!
    expect(volver.attributes('aria-label')).toBe('Volver al original: Notas')
  })

  it('mientras espera a la PC la fila lo dice y sus botones quedan deshabilitados', async () => {
    let fin!: (v: string | null) => void
    cambiarAtajoPc.mockReturnValue(new Promise((r) => (fin = r)))
    const f = FILAS()
    f[0].atajo = 'Ctrl+Alt+K'
    poner({ conectada: true, atajos: f })
    const w = montar()
    await botonCambiar(w, 'notas').trigger('click')
    tecla({ code: 'KeyJ', ctrlKey: true, altKey: true })
    await flushPromises()
    const filas = w.findAll('li.atajo')
    expect(filas[0].find('[role="status"]').text()).toBe('Esperando a la PC…')
    expect(filas[0].findAll('button').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    expect(botonCambiar(w, 'notch').attributes('disabled')).toBeUndefined()
    fin(null)
    await flushPromises()
    expect(w.text()).not.toContain('Esperando a la PC')
    expect(botonCambiar(w, 'notas').attributes('disabled')).toBeUndefined()
  })

  describe('elegir sin teclado', () => {
    const abrirPanel = async (w: ReturnType<typeof montar>, accion = 'notas') => {
      await botonCambiar(w, accion).trigger('click')
      await w.find('[data-sin-teclado]').trigger('click')
    }

    it('con el botón Elegir sin teclado aparece el panel con Ctrl, Alt, Shift y el selector', async () => {
      const w = montar()
      await botonCambiar(w, 'notas').trigger('click')
      expect(w.find('.at-armar').exists()).toBe(false)
      await w.find('[data-sin-teclado]').trigger('click')
      const toggles = w.findAll('.at-armar button[aria-pressed]')
      expect(toggles.map((b) => b.text())).toEqual(['Ctrl', 'Alt', 'Shift'])
      expect(w.find('.at-armar select').exists()).toBe(true)
      expect(w.find('.at-armar select').attributes('aria-label')).toBeTruthy()
    })

    it('arma Ctrl+Alt+K, valida y manda el pedido', async () => {
      cambiarAtajoPc.mockResolvedValue(null)
      const w = montar()
      await abrirPanel(w)
      const toggles = w.findAll('.at-armar button[aria-pressed]')
      await toggles[0].trigger('click')
      await toggles[1].trigger('click')
      expect(toggles[0].attributes('aria-pressed')).toBe('true')
      await w.find('.at-armar select').setValue('KeyK')
      await w.find('[data-armar-aplicar]').trigger('click')
      await flushPromises()
      expect(cambiarAtajoPc).toHaveBeenCalledWith('notas', 'Ctrl+Alt+K')
      expect(capturandoAtajo.value).toBe(false)
      expect(w.find('.at-armar').exists()).toBe(false)
    })

    it('una combinación inválida muestra el error y no llama a la API', async () => {
      const w = montar()
      await abrirPanel(w)
      await w.find('.at-armar select').setValue('KeyK')
      await w.find('[data-armar-aplicar]').trigger('click')
      await flushPromises()
      expect(cambiarAtajoPc).not.toHaveBeenCalled()
      expect(w.find('[role="alert"]').text()).toBe('Esa combinación no sirve')
    })

    it('una combinación que usa otra acción lo dice', async () => {
      const w = montar()
      await abrirPanel(w)
      const toggles = w.findAll('.at-armar button[aria-pressed]')
      await toggles[0].trigger('click')
      await toggles[1].trigger('click')
      await w.find('.at-armar select').setValue('KeyG')
      await w.find('[data-armar-aplicar]').trigger('click')
      await flushPromises()
      expect(cambiarAtajoPc).not.toHaveBeenCalled()
      expect(w.find('[role="alert"]').text()).toBe('Ya lo usa Exploradora')
    })

    it('Cancelar cierra el panel y devuelve el foco a Cambiar', async () => {
      const w = montar()
      await abrirPanel(w)
      await w.find('.at-armar [data-armar-cancelar]').trigger('click')
      await flushPromises()
      expect(w.find('.at-armar').exists()).toBe(false)
      expect(capturandoAtajo.value).toBe(false)
      expect(document.activeElement).toBe(botonCambiar(w, 'notas').element)
    })

    it('en un celu sin teclado (hover: none y pointer: coarse) el panel aparece solo', async () => {
      const mm = window.matchMedia
      window.matchMedia = ((q: string) => ({ matches: q === '(hover: none) and (pointer: coarse)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia
      try {
        const w = montar()
        await botonCambiar(w, 'notas').trigger('click')
        expect(w.find('.at-armar').exists()).toBe(true)
      } finally {
        window.matchMedia = mm
      }
    })
  })
})
