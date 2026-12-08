// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ComposerMenu from './ComposerMenu.vue'

vi.mock('../motion', () => ({
  gsap: {
    fromTo: (_el: unknown, _a: unknown, b: { onComplete?: () => void }) => b.onComplete?.(),
    to: (_el: unknown, b: { onComplete?: () => void }) => b.onComplete?.(),
  },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
  haptic: () => {},
}))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))

function pantalla(angosta: boolean) {
  window.matchMedia = ((q: string) => ({ matches: angosta && q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as never
}

const props = { comandosOk: true, terminalOk: true }

function montar(extra = {}) {
  return mount(ComposerMenu, { props: { ...props, ...extra }, attachTo: document.body })
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('ComposerMenu en escritorio', () => {
  it('un solo botón con nombre accesible abre un menú con las tres opciones', async () => {
    pantalla(false)
    const w = montar()
    const boton = w.find('button.menu-btn')
    expect(boton.attributes('aria-label')).toBeTruthy()
    expect(boton.attributes('aria-expanded')).toBe('false')
    expect(w.find('[role="menu"]').exists()).toBe(false)
    await boton.trigger('click')
    expect(boton.attributes('aria-expanded')).toBe('true')
    const items = w.findAll('[role="menuitem"]')
    expect(items).toHaveLength(3)
    w.unmount()
  })

  it('elegir una opción avisa cuál y cierra', async () => {
    pantalla(false)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    const items = w.findAll('[role="menuitem"]')
    await items[1].trigger('click')
    expect(w.emitted('elegir')).toEqual([['archivo']])
    expect(w.find('[role="menu"]').exists()).toBe(false)
    await w.find('button.menu-btn').trigger('click')
    await w.findAll('[role="menuitem"]')[0].trigger('click')
    await w.find('button.menu-btn').trigger('click')
    await w.findAll('[role="menuitem"]')[2].trigger('click')
    expect(w.emitted('elegir')).toEqual([['archivo'], ['comandos'], ['terminal']])
    w.unmount()
  })

  it('las opciones que piden la caja vacía quedan apagadas y no avisan', async () => {
    pantalla(false)
    const w = montar({ comandosOk: false, terminalOk: false })
    await w.find('button.menu-btn').trigger('click')
    const items = w.findAll('[role="menuitem"]')
    expect(items[0].attributes('aria-disabled')).toBe('true')
    expect(items[1].attributes('aria-disabled')).toBeUndefined()
    expect(items[2].attributes('aria-disabled')).toBe('true')
    await items[0].trigger('click')
    await items[2].trigger('click')
    expect(w.emitted('elegir')).toBeUndefined()
    expect(w.find('[role="menu"]').exists()).toBe(true)
    w.unmount()
  })

  it('Escape cierra y devuelve el foco al botón; tocar afuera también cierra', async () => {
    pantalla(false)
    const w = montar()
    const boton = w.find('button.menu-btn')
    await boton.trigger('click')
    await w.find('[role="menu"]').trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(boton.element)
    await boton.trigger('click')
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await flushPromises()
    expect(w.find('[role="menu"]').exists()).toBe(false)
    w.unmount()
  })

  it('las flechas mueven el foco entre las opciones', async () => {
    pantalla(false)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    const items = w.findAll('[role="menuitem"]')
    expect(document.activeElement).toBe(items[0].element)
    await w.find('[role="menu"]').trigger('keydown', { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1].element)
    await w.find('[role="menu"]').trigger('keydown', { key: 'ArrowUp' })
    await w.find('[role="menu"]').trigger('keydown', { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[2].element)
    w.unmount()
  })
})

describe('ComposerMenu en el celu', () => {
  it('abre una hoja inferior con título y las tres opciones', async () => {
    pantalla(true)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    const hoja = document.body.querySelector('[role="dialog"]')
    expect(hoja).toBeTruthy()
    expect(hoja!.classList.contains('sheet-panel')).toBe(true)
    expect(hoja!.querySelectorAll('button.opcion')).toHaveLength(3)
    ;(hoja!.querySelectorAll('button.opcion')[2] as HTMLButtonElement).click()
    await flushPromises()
    expect(w.emitted('elegir')).toEqual([['terminal']])
    w.unmount()
  })

  it('el botón deshabilitado no abre nada', async () => {
    pantalla(true)
    const w = montar({ disabled: true })
    await w.find('button.menu-btn').trigger('click')
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    w.unmount()
  })
})

describe('ComposerMenu: estados y accesibilidad', () => {
  it('Archivo se apaga con archivoOk en false y avisa por qué', async () => {
    pantalla(false)
    const w = montar({ archivoOk: false, pistas: { archivo: 'No en un comando' } })
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    const it = w.findAll('[role="menuitem"]')[1]
    expect(it.attributes('aria-disabled')).toBe('true')
    expect(it.text()).toContain('No en un comando')
    await it.trigger('click')
    expect(w.emitted('elegir')).toBeUndefined()
    w.unmount()
  })

  it('una opción apagada muestra su pista y no la de la caja vacía', async () => {
    pantalla(false)
    const w = montar({ terminalOk: false, pistas: { terminal: 'La sesión está trabajando' } })
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    expect(w.findAll('[role="menuitem"]')[2].text()).toContain('La sesión está trabajando')
    w.unmount()
  })

  it('si disabled pasa a true con el menú abierto, se cierra', async () => {
    pantalla(false)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    expect(w.find('[role="menu"]').exists()).toBe(true)
    await w.setProps({ disabled: true })
    await flushPromises()
    expect(w.find('[role="menu"]').exists()).toBe(false)
    w.unmount()
  })

  it('si disabled pasa a true con la hoja abierta, se cierra', async () => {
    pantalla(true)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[role="dialog"]')).toBeTruthy()
    await w.setProps({ disabled: true })
    await flushPromises()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    w.unmount()
  })

  it('en el popover, si el foco sale del menú con Tab, se cierra', async () => {
    pantalla(false)
    const w = montar()
    const otro = document.createElement('button')
    document.body.appendChild(otro)
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    await w.find('[role="menuitem"]').trigger('focusout', { relatedTarget: otro })
    await flushPromises()
    expect(w.find('[role="menu"]').exists()).toBe(false)
    w.unmount()
  })

  it('el foco que pasa de una opción a otra no cierra el menú', async () => {
    pantalla(false)
    const w = montar()
    await w.find('button.menu-btn').trigger('click')
    await flushPromises()
    const items = w.findAll('[role="menuitem"]')
    await items[0].trigger('focusout', { relatedTarget: items[1].element })
    expect(w.find('[role="menu"]').exists()).toBe(true)
    w.unmount()
  })

  it('aria-haspopup es menu con popover y dialog cuando abre la hoja', () => {
    pantalla(false)
    const a = montar()
    expect(a.find('button.menu-btn').attributes('aria-haspopup')).toBe('menu')
    a.unmount()
    pantalla(true)
    const b = montar()
    expect(b.find('button.menu-btn').attributes('aria-haspopup')).toBe('dialog')
    b.unmount()
  })
})
