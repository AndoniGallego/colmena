// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: q.includes('fine'), media: q, addEventListener() {}, removeEventListener() {} })) as never
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never

const h = vi.hoisted(() => ({ busy: null as null | { value: boolean }, items: null as null | { value: unknown[] } }))

const buscarArchivos = vi.fn(async (_pane: string, _q: string): Promise<{ archivos: string[]; recortado: boolean }> => ({ archivos: ['src/app.py'], recortado: false }))
const listarComandos = vi.fn(async (_pane: string) => [{ nombre: 'deploy', descripcion: 'Despliega', origen: 'usuario' as const }])
const comandosCorridos = vi.fn(async (_pane: string) => ['git status', 'git diff'])
const correrComandoLibre = vi.fn(async (_b: unknown, _t: string) => {})
vi.mock('../api/composerApi', () => ({
  buscarArchivos: (p: string, q: string) => buscarArchivos(p, q),
  listarComandos: (p: string) => listarComandos(p),
  comandosCorridos: (p: string) => comandosCorridos(p),
  correrComandoLibre: (b: unknown, t: string) => correrComandoLibre(b, t),
}))
vi.mock('../state/session', async (orig) => ({ ...(await orig<Record<string, unknown>>()), sendFromSession: vi.fn() }))
vi.mock('../state/voz', async () => {
  const { ref } = await import('vue')
  h.busy = ref(false)
  return { useVozInput: () => ({ voz: { available: ref(false), busy: h.busy, cancel: () => {} }, onKeydown: () => {} }) }
})
vi.mock('../state/attachments', async () => {
  const { ref } = await import('vue')
  h.items = ref<unknown[]>([])
  return {
    useAttachments: () => ({ items: h.items, notice: ref(null), busy: ref(false), failed: ref(false), ids: ref([]), add() {}, remove() {}, retry() {} }),
  }
})

const { ventana } = await import('../state/terminalWrite')
const { default: SessionComposer } = await import('./SessionComposer.vue')

const props = { paneId: 'w1:p1', label: 'Uno', name: 'Uno', blocked: false, working: false }
const montar = (extra = {}) =>
  mount(SessionComposer, { props: { ...props, ...extra }, attachTo: document.body, global: { stubs: { VozButton: true, VozStrip: true } } })
type W = ReturnType<typeof montar>

async function escribir(w: W, valor: string, espera = 300) {
  const ta = w.find('textarea')
  const el = ta.element as HTMLTextAreaElement
  el.value = valor
  el.setSelectionRange(valor.length, valor.length)
  await ta.trigger('input')
  await vi.advanceTimersByTimeAsync(espera)
  await flushPromises()
}

/** Dispara la tecla y dice si el componente la frenó (preventDefault). */
function tecla(w: W, key: string): boolean {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  w.find('textarea').element.dispatchEvent(e)
  return e.defaultPrevented
}

const menu = (w: W) => w.findComponent({ name: 'ComposerMenu' })
const enviar = (w: W) => w.findComponent({ name: 'EnterKey' })
const valor = (w: W) => (w.find('textarea').element as HTMLTextAreaElement).value
const adjunto = { status: 'ready', id: 'a', name: 'a.png', kind: 'image' }

beforeEach(() => {
  vi.useFakeTimers()
  ventana.token = 'abierta'
  ventana.venceAt = Date.now() + 60_000
  ventana.idleAt = Date.now() + 60_000
  ventana.now = Date.now()
  h.busy!.value = false
  h.items!.value = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.body.innerHTML = ''
})

describe('modo !: botón y dictado', () => {
  it('el botón queda deshabilitado con adjuntos', async () => {
    h.items!.value = [adjunto]
    const w = montar()
    await escribir(w, '!ls')
    expect(enviar(w).props('disabled')).toBe(true)
    w.unmount()
  })

  it('el botón queda deshabilitado con dictado activo', async () => {
    const w = montar()
    await escribir(w, '!ls')
    expect(enviar(w).props('disabled')).toBeFalsy()
    h.busy!.value = true
    await flushPromises()
    expect(enviar(w).props('disabled')).toBe(true)
    w.unmount()
  })

  it('con dictado activo, mandar el comando no lo corre', async () => {
    const w = montar()
    await escribir(w, '!ls')
    h.busy!.value = true
    await w.find('form.field').trigger('submit')
    await flushPromises()
    expect(correrComandoLibre).not.toHaveBeenCalled()
    expect(w.findComponent({ name: 'TerminalPinSheet' }).props('open')).toBe(false)
    w.unmount()
  })
})

describe('botón de menú: estados', () => {
  it('Correr en la terminal se apaga con la sesión trabajando, con adjuntos o con dictado', async () => {
    const w = montar()
    expect(menu(w).props('terminalOk')).toBe(true)
    await w.setProps({ working: true })
    expect(menu(w).props('terminalOk')).toBe(false)
    expect(menu(w).props('pistas')?.terminal).toMatch(/trabajando/)
    await w.setProps({ working: false })
    h.items!.value = [adjunto]
    await flushPromises()
    expect(menu(w).props('terminalOk')).toBe(false)
    expect(menu(w).props('pistas')?.terminal).toMatch(/adjuntos/)
    h.items!.value = []
    h.busy!.value = true
    await flushPromises()
    expect(menu(w).props('terminalOk')).toBe(false)
    w.unmount()
  })

  it('Archivo se apaga en modo !', async () => {
    const w = montar()
    expect(menu(w).props('archivoOk')).toBe(true)
    await escribir(w, '!ls')
    expect(menu(w).props('archivoOk')).toBe(false)
    w.unmount()
  })

  it('todo el menú se apaga durante el dictado', async () => {
    const w = montar()
    expect(menu(w).props('disabled')).toBeFalsy()
    h.busy!.value = true
    await flushPromises()
    expect(menu(w).props('disabled')).toBe(true)
    w.unmount()
  })
})

describe('@archivo colgado', () => {
  it('Tab sale del textarea mientras busca, Enter sigue frenado', async () => {
    buscarArchivos.mockImplementationOnce(() => new Promise(() => {}))
    const w = montar()
    await escribir(w, 'mirá @a', 200)
    expect(tecla(w, 'Tab')).toBe(false)
    expect(tecla(w, 'Enter')).toBe(true)
    w.unmount()
  })
})

describe('lista de @archivo y el foco', () => {
  it('se cierra al perder el foco y vuelve al recuperarlo', async () => {
    const w = montar()
    await escribir(w, '@src')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await w.find('textarea').trigger('blur')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await w.find('textarea').trigger('focus')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    w.unmount()
  })
})

describe('lista de / y !', () => {
  it('se cierra al perder el foco y vuelve al recuperarlo', async () => {
    const w = montar()
    await escribir(w, '/')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await w.find('textarea').trigger('blur')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await w.find('textarea').trigger('focus')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    w.unmount()
  })

  it('tocar una fila no le saca el foco a la caja (mousedown frenado)', async () => {
    const w = montar()
    await escribir(w, '/')
    const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    w.find('[role="option"]').element.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    w.unmount()
  })

  it('en / Tab elige la fila activa', async () => {
    const w = montar()
    await escribir(w, '/dep')
    expect(tecla(w, 'Tab')).toBe(true)
    await flushPromises()
    expect(valor(w)).toContain('/deploy')
    w.unmount()
  })

  it('en ! con la lista sola, Tab sale del textarea', async () => {
    const w = montar()
    await escribir(w, '!git')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    expect(tecla(w, 'Tab')).toBe(false)
    expect(valor(w)).toBe('!git')
    w.unmount()
  })

  it('en ! tras navegar con flechas, Tab elige', async () => {
    const w = montar()
    await escribir(w, '!git')
    expect(tecla(w, 'ArrowDown')).toBe(true)
    expect(tecla(w, 'Tab')).toBe(true)
    await flushPromises()
    expect(valor(w)).toBe('!git diff')
    w.unmount()
  })

  it('Escape descarta la lista', async () => {
    const w = montar()
    await escribir(w, '!git')
    tecla(w, 'Escape')
    await flushPromises()
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })
})
