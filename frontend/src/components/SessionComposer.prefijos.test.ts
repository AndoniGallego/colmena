// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never

const buscarArchivos = vi.fn(async (_pane: string, _q: string) => ({ archivos: ['src/app.py', 'src/componentes/Boton.vue'], recortado: false }))
const correrComandoLibre = vi.fn(async (_b: unknown, _t: string) => {})
vi.mock('../api/composerApi', () => ({
  buscarArchivos: (p: string, q: string) => buscarArchivos(p, q),
  correrComandoLibre: (b: unknown, t: string) => correrComandoLibre(b, t),
}))
const sendFromSession = vi.fn()
vi.mock('../state/session', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  sendFromSession: (...a: unknown[]) => sendFromSession(...a),
}))
vi.mock('../state/voz', async () => {
  const { ref } = await import('vue')
  return {
    useVozInput: () => ({ voz: { available: ref(false), busy: ref(false), cancel: () => {} }, onKeydown: () => {} }),
  }
})
const abrirVentana =vi.fn(async (_pin: string) => ({ token: 'tok', vence_en: 300, inactividad: 120 }))
vi.mock('../state/app', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  abrirVentana: (pin: string) => abrirVentana(pin),
  cerrarVentana: async () => {},
}))

const { ventana } = await import('../state/terminalWrite')
const { default: SessionComposer } = await import('./SessionComposer.vue')

const props = { paneId: 'w1:p1', label: 'Uno', name: 'Uno', blocked: false, working: false }

function montar(extra = {}) {
  return mount(SessionComposer, {
    props: { ...props, ...extra },
    attachTo: document.body,
    global: { stubs: { VozButton: true, VozStrip: true } },
  })
}

async function escribir(w: ReturnType<typeof montar>, valor: string) {
  const ta = w.find('textarea')
  const el = ta.element as HTMLTextAreaElement
  el.value = valor
  el.setSelectionRange(valor.length, valor.length)
  await ta.trigger('input')
  await vi.advanceTimersByTimeAsync(300)
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers()
  ventana.token = ''
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

describe('SessionComposer @archivo', () => {
  it('al escribir @ muestra los archivos de la sesión y Enter inserta la ruta', async () => {
    const w = montar()
    await escribir(w, 'mirá @ap')
    expect(buscarArchivos).toHaveBeenLastCalledWith('w1:p1', 'ap')
    const opciones = w.findAll('[role="option"]')
    expect(opciones).toHaveLength(2)
    expect(opciones[0].attributes('aria-selected')).toBe('true')
    await w.find('textarea').trigger('keydown', { key: 'ArrowDown' })
    expect(w.findAll('[role="option"]')[1].attributes('aria-selected')).toBe('true')
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toBe('mirá @src/componentes/Boton.vue ')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(sendFromSession).not.toHaveBeenCalled()
    w.unmount()
  })

  it('tocar una opción la inserta y Esc cierra el selector', async () => {
    const w = montar()
    await escribir(w, '@')
    await w.findAll('[role="option"]')[0].trigger('click')
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toBe('@src/app.py ')
    await escribir(w, '@src/app.py y @b')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await w.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('SessionComposer !comando', () => {
  it('muestra el modo comando y no busca archivos', async () => {
    const w = montar()
    await escribir(w, '!git status @x')
    expect(w.find('.modo-comando').exists()).toBe(true)
    expect(w.find('.field').classes()).toContain('bang')
    expect(buscarArchivos).not.toHaveBeenCalled()
    w.unmount()
  })

  it('sin escritura abierta pide el PIN y después corre el comando sin el !', async () => {
    const w = montar()
    await escribir(w, '!git status')
    await w.find('form.field').trigger('submit')
    await flushPromises()
    expect(sendFromSession).not.toHaveBeenCalled()
    expect(correrComandoLibre).not.toHaveBeenCalled()
    const pin = w.findComponent({ name: 'TerminalPinSheet' })
    expect(pin.props('open')).toBe(true)
    pin.vm.$emit('submit', '12345678')
    await flushPromises()
    expect(abrirVentana).toHaveBeenCalledWith('12345678')
    expect(correrComandoLibre).toHaveBeenCalledTimes(1)
    const [body, token] = correrComandoLibre.mock.calls[0] as [{ pane_id: string; comando: string; id: string }, string]
    expect(body.pane_id).toBe('w1:p1')
    expect(body.comando).toBe('git status')
    expect(token).toBe('tok')
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toBe('')
    w.unmount()
  })

  it('con la escritura abierta corre directo; un comando inválido no sale', async () => {
    ventana.token = 'abierta'
    ventana.venceAt = Date.now() + 60_000
    ventana.idleAt = Date.now() + 60_000
    ventana.now = Date.now()
    const w = montar()
    await escribir(w, '!-rf')
    await w.find('form.field').trigger('submit')
    await flushPromises()
    expect(correrComandoLibre).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').exists()).toBe(true)
    await escribir(w, '!ls')
    await w.find('form.field').trigger('submit')
    await flushPromises()
    expect(correrComandoLibre).toHaveBeenCalledTimes(1)
    expect(correrComandoLibre.mock.calls[0][1]).toBe('abierta')
    w.unmount()
  })

  it('mientras la sesión trabaja no se puede mandar un comando', async () => {
    ventana.token = ''
    const w = montar({ working: true })
    await escribir(w, '!ls')
    await w.find('form.field').trigger('submit')
    await flushPromises()
    expect(correrComandoLibre).not.toHaveBeenCalled()
    expect(sendFromSession).not.toHaveBeenCalled()
    w.unmount()
  })
})

describe('SessionComposer @archivo mientras llega la búsqueda', () => {
  it('Enter no elige de la lista vieja ni manda el mensaje mientras carga la nueva', async () => {
    const w = montar()
    await escribir(w, '@a')
    expect(w.findAll('[role="option"]')).toHaveLength(2)
    const ta = w.find('textarea')
    const el = ta.element as HTMLTextAreaElement
    el.value = '@ab'
    el.setSelectionRange(3, 3)
    await ta.trigger('input')
    await ta.trigger('keydown', { key: 'Enter' })
    expect(el.value).toBe('@ab')
    expect(sendFromSession).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    await ta.trigger('keydown', { key: 'Enter' })
    expect(el.value).toBe('@src/app.py ')
    w.unmount()
  })

  it('con la lista vacía y cargando, Enter no manda la @parcial', async () => {
    const previo = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as never
    const w = montar()
    const ta = w.find('textarea')
    const el = ta.element as HTMLTextAreaElement
    el.value = 'mirá @zz'
    el.setSelectionRange(8, 8)
    await ta.trigger('input')
    await ta.trigger('keydown', { key: 'Enter' })
    expect(sendFromSession).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
    await ta.trigger('keydown', { key: 'Enter' })
    expect(sendFromSession).not.toHaveBeenCalled()
    window.matchMedia = previo
    w.unmount()
  })
})

describe('SessionComposer !comando: botón de enviar', () => {
  it('queda deshabilitado si la sesión trabaja', async () => {
    const w = montar({ working: true })
    await escribir(w, '!ls')
    expect(w.findComponent({ name: 'EnterKey' }).props('disabled')).toBe(true)
    w.unmount()
  })
  it('queda habilitado con un comando válido y la sesión libre', async () => {
    const w = montar()
    await escribir(w, '!ls')
    expect(w.findComponent({ name: 'EnterKey' }).props('disabled')).toBeFalsy()
    w.unmount()
  })
})
