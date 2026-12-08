// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

window.matchMedia = ((q: string) => ({ matches: q.includes('fine'), media: q, addEventListener() {}, removeEventListener() {} })) as never
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never

const buscarArchivos = vi.fn(async (_pane: string, _q: string) => ({ archivos: ['src/app.py'], recortado: false }))
const listarComandos = vi.fn(async (_pane: string) => [
  { nombre: 'deploy', descripcion: 'Despliega a producción', origen: 'usuario' as const },
  { nombre: 'superpowers:plan', descripcion: 'Planea el trabajo', origen: 'plugin' as const },
  { nombre: 'compact', descripcion: 'duplicado del integrado', origen: 'proyecto' as const },
])
const comandosCorridos = vi.fn(async (_pane: string) => ['git status', 'git diff', 'npm test'])
const correrComandoLibre = vi.fn(async (_b: unknown, _t: string) => {})
vi.mock('../api/composerApi', () => ({
  buscarArchivos: (p: string, q: string) => buscarArchivos(p, q),
  listarComandos: (p: string) => listarComandos(p),
  comandosCorridos: (p: string) => comandosCorridos(p),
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

const valor = (w: ReturnType<typeof montar>) => (w.find('textarea').element as HTMLTextAreaElement).value
const nombres = (w: ReturnType<typeof montar>) => w.findAll('[role="option"] .nombre').map((n) => n.text())

beforeEach(() => {
  vi.useFakeTimers()
  ventana.token = ''
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
  document.body.innerHTML = ''
})

describe('SessionComposer /comando', () => {
  it('al escribir / lista los integrados y los de la sesión con su descripción, sin duplicar', async () => {
    const w = montar()
    await escribir(w, '/')
    expect(listarComandos).toHaveBeenCalledWith('w1:p1')
    const lista = nombres(w)
    expect(lista).toContain('/compact')
    expect(lista).toContain('/deploy')
    expect(lista).toContain('/superpowers:plan')
    expect(lista.filter((n) => n === '/compact')).toHaveLength(1)
    expect(w.text()).toContain('Despliega a producción')
    expect(w.find('[role="listbox"]').attributes('aria-label')).toBeTruthy()
    w.unmount()
  })

  it('filtra mientras se escribe y Enter pega el elegido sin mandar el mensaje', async () => {
    const w = montar()
    await escribir(w, '/dep')
    expect(nombres(w)).toEqual(['/deploy'])
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(valor(w)).toBe('/deploy ')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(sendFromSession).not.toHaveBeenCalled()
    w.unmount()
  })

  it('flechas cambian el activo y un toque pega esa opción', async () => {
    const w = montar()
    await escribir(w, '/')
    const ta = w.find('textarea')
    await ta.trigger('keydown', { key: 'ArrowDown' })
    expect(w.findAll('[role="option"]')[1].attributes('aria-selected')).toBe('true')
    await w.findAll('[role="option"]')[0].trigger('click')
    expect(valor(w)).toMatch(/^\/[\w:-]+ $/)
    w.unmount()
  })

  it('con el nombre ya escrito entero, Enter lo manda como mensaje normal, tal cual', async () => {
    const w = montar()
    await escribir(w, '/compact')
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(sendFromSession).toHaveBeenCalledTimes(1)
    expect(sendFromSession.mock.calls[0][2]).toBe('/compact')
    w.unmount()
  })

  it('un comando con argumentos va completo como mensaje y no abre la lista', async () => {
    const w = montar()
    await escribir(w, '/deploy staging')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(sendFromSession.mock.calls[0][2]).toBe('/deploy staging')
    w.unmount()
  })

  it('Tab pega el activo aunque el nombre esté completo; Esc cierra la lista', async () => {
    const w = montar()
    await escribir(w, '/comp')
    await w.find('textarea').trigger('keydown', { key: 'Tab' })
    expect(valor(w)).toBe('/compact ')
    await escribir(w, '/de')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await w.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })

  it('no abre la lista con una ruta, en medio del texto ni sin coincidencias', async () => {
    const w = montar()
    await escribir(w, '/home/cc/x')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    await escribir(w, 'hola /dep')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(listarComandos).not.toHaveBeenCalled()
    await escribir(w, '/zzzz')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.find('.estado').exists()).toBe(true)
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(sendFromSession.mock.calls[0][2]).toBe('/zzzz')
    w.unmount()
  })

  it('si falla traer los de la sesión, igual ofrece los integrados y avisa', async () => {
    listarComandos.mockRejectedValueOnce(new Error('x'))
    const w = montar()
    await escribir(w, '/')
    expect(nombres(w)).toContain('/compact')
    expect(nombres(w)).not.toContain('/deploy')
    expect(w.find('[role="alert"]').exists()).toBe(true)
    w.unmount()
  })

  it('el teclado de aria apunta a la opción activa', async () => {
    const w = montar()
    await escribir(w, '/')
    const ta = w.find('textarea')
    const id = ta.attributes('aria-activedescendant')
    expect(id).toBeTruthy()
    expect(document.getElementById(id!)?.getAttribute('aria-selected')).toBe('true')
    w.unmount()
  })
})

describe('SessionComposer Enter con un /comando escrito', () => {
  const op = (nombre: string, descripcion = 'x') => ({ nombre, descripcion, origen: 'plugin' as const })

  it('/status que está en la lista lo manda tal cual, no lo cambia por vercel:status', async () => {
    listarComandos.mockResolvedValueOnce([op('vercel:status', 'Estado de Vercel')])
    const w = montar()
    await escribir(w, '/status')
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(sendFromSession.mock.calls[0][2]).toBe('/status')
    w.unmount()
  })

  it('/odd no está en la lista y la fila 0 no empieza con eso: se manda tal cual', async () => {
    listarComandos.mockResolvedValueOnce([op('kit:odd', 'Protocolo ODD')])
    const w = montar()
    await escribir(w, '/odd')
    expect(nombres(w)).toEqual(['/kit:odd'])
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(sendFromSession.mock.calls[0][2]).toBe('/odd')
    w.unmount()
  })

  it('con las flechas usadas, Enter sí elige aunque la fila no empiece con lo escrito', async () => {
    listarComandos.mockResolvedValueOnce([op('kit:odd'), op('otro:odd')])
    const w = montar()
    await escribir(w, '/odd')
    await w.find('textarea').trigger('keydown', { key: 'ArrowDown' })
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(valor(w)).toBe('/otro:odd ')
    expect(sendFromSession).not.toHaveBeenCalled()
    w.unmount()
  })

  it('/od con la fila 0 que empieza con eso elige y completa', async () => {
    listarComandos.mockResolvedValueOnce([op('odd-mode')])
    const w = montar()
    await escribir(w, '/od')
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(valor(w)).toBe('/odd-mode ')
    expect(sendFromSession).not.toHaveBeenCalled()
    w.unmount()
  })

  it('los integrados comunes de Claude Code están en la lista', async () => {
    const w = montar()
    await escribir(w, '/')
    const todos = [...(w.findAll('[role="option"] .nombre').map((n) => n.text()))]
    for (const n of ['status', 'config', 'mcp', 'agents', 'permissions', 'doctor', 'hooks', 'add-dir']) {
      await escribir(w, `/${n}`)
      expect(nombres(w)[0]).toBe(`/${n}`)
    }
    expect(todos.length).toBeGreaterThan(0)
    w.unmount()
  })
})

describe('SessionComposer fila activa fuera de rango', () => {
  it('si cambian las filas pero no la consulta, Enter no queda muerto', async () => {
    const w = montar()
    await escribir(w, '/')
    await w.find('textarea').trigger('keydown', { key: 'ArrowUp' })
    const ultimo = w.findAll('[role="option"]').length - 1
    expect(w.findAll('[role="option"]')[ultimo].attributes('aria-selected')).toBe('true')
    listarComandos.mockResolvedValueOnce([])
    await w.setProps({ paneId: 'w1:p2' })
    await escribir(w, '/')
    expect(w.findAll('[role="option"]').length).toBeLessThan(ultimo + 1)
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(valor(w)).toBe('/compact ')
    w.unmount()
  })
})

describe('SessionComposer cambio de sesión', () => {
  it('si se cambia de sesión mientras cargan los comandos, la nueva pide y muestra los suyos', async () => {
    listarComandos.mockImplementationOnce(() => new Promise(() => {}))
    const w = montar()
    await escribir(w, '/')
    expect(listarComandos).toHaveBeenCalledTimes(1)
    await w.setProps({ paneId: 'w1:p2' })
    listarComandos.mockResolvedValueOnce([{ nombre: 'solo-b', descripcion: 'De la otra sesión', origen: 'proyecto' as const }])
    await escribir(w, '')
    await escribir(w, '/')
    expect(listarComandos).toHaveBeenLastCalledWith('w1:p2')
    expect(nombres(w)).toContain('/solo-b')
    w.unmount()
  })

  it('las sugerencias de ! también se piden de nuevo en la sesión nueva', async () => {
    comandosCorridos.mockImplementationOnce(() => new Promise(() => {}))
    const w = montar()
    await escribir(w, '!')
    await w.setProps({ paneId: 'w1:p2' })
    await escribir(w, '')
    comandosCorridos.mockResolvedValueOnce(['ls -la'])
    await escribir(w, '!')
    expect(comandosCorridos).toHaveBeenLastCalledWith('w1:p2')
    expect(nombres(w)).toEqual(['ls -la'])
    w.unmount()
  })
})

describe('SessionComposer sugerencias de !', () => {
  it('al escribir ! ofrece lo corrido antes y filtra mientras se tipea', async () => {
    const w = montar()
    await escribir(w, '!')
    expect(comandosCorridos).toHaveBeenCalledWith('w1:p1')
    expect(nombres(w)).toEqual(['git status', 'git diff', 'npm test'])
    await escribir(w, '!git')
    expect(nombres(w)).toEqual(['git status', 'git diff'])
    expect(buscarArchivos).not.toHaveBeenCalled()
    w.unmount()
  })

  it('Tab o un toque pegan el comando con el !; Enter sin haber elegido corre lo escrito', async () => {
    ventana.token = 'abierta'
    ventana.venceAt = Date.now() + 60_000
    ventana.idleAt = Date.now() + 60_000
    ventana.now = Date.now()
    const w = montar()
    await escribir(w, '!git')
    await w.find('textarea').trigger('keydown', { key: 'ArrowDown' })
    await w.find('textarea').trigger('keydown', { key: 'ArrowUp' })
    await w.find('textarea').trigger('keydown', { key: 'Tab' })
    expect(valor(w)).toBe('!git status')
    await escribir(w, '!n')
    await w.findAll('[role="option"]')[0].trigger('click')
    expect(valor(w)).toBe('!npm test')
    await escribir(w, '!git')
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(correrComandoLibre).toHaveBeenCalledTimes(1)
    expect((correrComandoLibre.mock.calls[0][0] as { comando: string }).comando).toBe('git')
    w.unmount()
  })

  it('con flechas Enter sí elige la sugerencia', async () => {
    const w = montar()
    await escribir(w, '!git')
    await w.find('textarea').trigger('keydown', { key: 'ArrowDown' })
    await w.find('textarea').trigger('keydown', { key: 'Enter' })
    expect(valor(w)).toBe('!git diff')
    expect(correrComandoLibre).not.toHaveBeenCalled()
    w.unmount()
  })

  it('sin comandos corridos no muestra lista; Esc la cierra', async () => {
    comandosCorridos.mockResolvedValueOnce([])
    const w = montar()
    await escribir(w, '!')
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    expect(w.find('.modo-comando').exists()).toBe(true)
    w.unmount()
  })

  it('Esc cierra la lista de sugerencias', async () => {
    const w = montar()
    await escribir(w, '!g')
    expect(w.find('[role="listbox"]').exists()).toBe(true)
    await w.find('textarea').trigger('keydown', { key: 'Escape' })
    expect(w.find('[role="listbox"]').exists()).toBe(false)
    w.unmount()
  })
})

describe('SessionComposer menú de inserción', () => {
  async function abrirMenu(w: ReturnType<typeof montar>, i: number) {
    await w.find('button.menu-btn').trigger('click')
    await w.findAll('[role="menuitem"]')[i].trigger('click')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromises()
  }

  it('Comandos y skills pone / y abre la lista', async () => {
    const w = montar()
    await abrirMenu(w, 0)
    expect(valor(w)).toBe('/')
    expect(nombres(w)).toContain('/compact')
    w.unmount()
  })

  it('Archivo pone @ y abre la lista de archivos', async () => {
    const w = montar()
    await abrirMenu(w, 1)
    expect(valor(w)).toBe('@')
    expect(buscarArchivos).toHaveBeenCalledWith('w1:p1', '')
    expect(nombres(w)).toEqual(['app.py'])
    w.unmount()
  })

  it('Archivo con texto previo agrega la @ separada por un espacio', async () => {
    const w = montar()
    await escribir(w, 'mirá')
    await abrirMenu(w, 1)
    expect(valor(w)).toBe('mirá @')
    w.unmount()
  })

  it('Correr en la terminal pone ! y muestra las sugerencias', async () => {
    const w = montar()
    await abrirMenu(w, 2)
    expect(valor(w)).toBe('!')
    expect(nombres(w)).toEqual(['git status', 'git diff', 'npm test'])
    w.unmount()
  })

  it('con texto escrito, Comandos y Terminal quedan apagadas; Archivo sigue disponible', async () => {
    const w = montar()
    await escribir(w, 'hola')
    await w.find('button.menu-btn').trigger('click')
    const items = w.findAll('[role="menuitem"]')
    expect(items[0].attributes('aria-disabled')).toBe('true')
    expect(items[1].attributes('aria-disabled')).toBeUndefined()
    expect(items[2].attributes('aria-disabled')).toBe('true')
    w.unmount()
  })

  it('bloqueada la sesión, el botón del menú no se puede usar', async () => {
    const w = montar({ blocked: true })
    expect(w.find('button.menu-btn').attributes('disabled')).toBeDefined()
    w.unmount()
  })
})
