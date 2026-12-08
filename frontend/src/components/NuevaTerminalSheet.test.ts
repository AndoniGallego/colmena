// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/types'

const api = vi.hoisted(() => ({
  getTerminalesCarpetas: vi.fn(),
  postTerminalesNueva: vi.fn(),
  postTerminalesNuevaTarea: vi.fn(),
  postTerminalesNuevaTareaConfiar: vi.fn(),
  boardState: { value: { board: null as unknown } },
}))
vi.mock('../state/app', () => api)
vi.mock('../motion', () => ({ gsap: { fromTo: (_e: unknown, _a: unknown, v: { onComplete?: () => void }) => v.onComplete?.(), to: (_e: unknown, v: { onComplete?: () => void }) => v.onComplete?.(), set: () => {} }, haptic: vi.fn(), isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }) }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

const { default: Sheet } = await import('./NuevaTerminalSheet.vue')
const { default: fuente } = await import('./NuevaTerminalSheet.vue?raw')

const CARPETAS = [
  { ruta: '~/Proyectos/orq', real: '/home/cc/Proyectos/orq', nombre: 'orq', repo: true },
  { ruta: '~/Proyectos/acmekit', real: '/home/cc/Proyectos/acmekit', nombre: 'acmekit', repo: true },
  { ruta: '~/Documents', nombre: 'Documents', repo: false },
]

const tick = async () => {
  for (let i = 0; i < 5; i++) await nextTick()
  await Promise.resolve()
  await nextTick()
}
const q = <T extends Element>(sel: string) => document.body.querySelector<T>(sel)
const botonAbrir = () => q<HTMLButtonElement>('button[type="submit"]')!

let app: ReturnType<typeof createApp>
const abierta = ref(false)

const grupoInicial = ref<string | undefined>(undefined)
const tareaInicial = ref<string | undefined>(undefined)

async function montar() {
  app = createApp({ render: () => h(Sheet, { open: abierta.value, grupoInicial: grupoInicial.value, tareaInicial: tareaInicial.value }) })
  app.mount(document.createElement('div'))
  abierta.value = true
  await tick()
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CARPETAS, grupos: [] })
  api.postTerminalesNuevaTarea.mockResolvedValue({ ok: true, pane_id: 'g1:p1', ruta: '/r', rama: 'feature/x' })
})
afterEach(() => {
  grupoInicial.value = undefined
  tareaInicial.value = undefined
  abierta.value = false
  app.unmount()
  document.body.innerHTML = ''
})

describe('NuevaTerminalSheet: nueva tarea', () => {
  it('abre en el último modo y con el último repo usado, solo entre repos', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    localStorage.setItem('orq.nuevaRepo', '~/Proyectos/acmekit')
    await montar()
    expect(q('textarea.tarea')).not.toBeNull()
    const filas = [...document.body.querySelectorAll('.carp')]
    expect(filas.map((f) => f.querySelector('.nom')?.textContent)).toEqual(['orq', 'acmekit'])
    expect(filas.find((f) => f.getAttribute('aria-pressed') === 'true')?.querySelector('.nom')?.textContent).toBe('acmekit')
  })

  it('no deja abrir sin tarea', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    expect(botonAbrir().disabled).toBe(true)
  })

  it('Ctrl+Enter envía solo repo y tarea, y recuerda el repo', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    const ta = q<HTMLTextAreaElement>('textarea.tarea')!
    ta.value = '  Arreglar el login  '
    ta.dispatchEvent(new Event('input'))
    await tick()
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await tick()
    expect(api.postTerminalesNuevaTarea).toHaveBeenCalledTimes(1)
    const body = api.postTerminalesNuevaTarea.mock.calls[0][0]
    expect(body).toMatchObject({ repo: '~/Proyectos/orq', tarea: 'Arreglar el login' })
    expect(body.nombre).toBeUndefined()
    expect(body.rama).toBeUndefined()
    expect(localStorage.getItem('orq.nuevaRepo')).toBe('~/Proyectos/orq')
  })

  it('Enter solo no envía', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    const ta = q<HTMLTextAreaElement>('textarea.tarea')!
    ta.value = 'algo'
    ta.dispatchEvent(new Event('input'))
    await tick()
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await tick()
    expect(api.postTerminalesNuevaTarea).not.toHaveBeenCalled()
  })

  it('cambiar de modo se recuerda', async () => {
    await montar()
    expect(q('textarea.tarea')).toBeNull()
    const btn = [...document.body.querySelectorAll('.modo button')].find((b) => b.textContent === 'Nueva Obrera Claude') as HTMLButtonElement
    btn.click()
    await tick()
    expect(q('textarea.tarea')).not.toBeNull()
    expect(localStorage.getItem('orq.nuevaModo')).toBe('tarea')
  })

  it('con tareaInicial abre en modo tarea con el brief y sin carpeta', async () => {
    localStorage.setItem('orq.nuevaRepo', '~/Proyectos/acmekit')
    tareaInicial.value = 'Propuesta del resumen: probar algo'
    await montar()
    expect(q<HTMLTextAreaElement>('textarea.tarea')!.value).toBe('Propuesta del resumen: probar algo')
    expect(document.body.querySelectorAll('.carp[aria-pressed="true"]')).toHaveLength(0)
    expect(botonAbrir().disabled).toBe(true)
    expect(api.postTerminalesNuevaTarea).not.toHaveBeenCalled()
  })

  it('con tareaInicial recorta al tope y no pisa el modo guardado', async () => {
    tareaInicial.value = 'y'.repeat(4500)
    await montar()
    expect(q<HTMLTextAreaElement>('textarea.tarea')!.value).toHaveLength(4000)
    expect(localStorage.getItem('orq.nuevaModo')).toBeNull()
  })

  it('al reabrir con otro brief muestra el nuevo', async () => {
    tareaInicial.value = 'primero'
    await montar()
    abierta.value = false
    await tick()
    tareaInicial.value = 'segundo'
    abierta.value = true
    await tick()
    expect(q<HTMLTextAreaElement>('textarea.tarea')!.value).toBe('segundo')
  })

  it('en modo terminal sigue mostrando las carpetas de siempre', async () => {
    await montar()
    expect(document.body.querySelectorAll('.carp')).toHaveLength(3)
  })
})

describe('NuevaTerminalSheet: ticket de Jira', () => {
  async function escribir(sel: string, valor: string) {
    const el = q<HTMLInputElement | HTMLTextAreaElement>(sel)!
    el.value = valor
    el.dispatchEvent(new Event('input'))
    await tick()
  }

  it('con ticket válido y sin nota se habilita, pasa a mayúsculas y manda ticket sin rama', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    expect(botonAbrir().disabled).toBe(true)
    await escribir('input.ticket', 'abc-123')
    expect(q<HTMLInputElement>('input.ticket')!.value).toBe('ABC-123')
    expect(botonAbrir().disabled).toBe(false)
    expect(q<HTMLTextAreaElement>('textarea.tarea')!.placeholder).toContain('Nota para Claude')
    expect(document.body.textContent).toContain('el flujo de tickets del kit de trabajo')
    botonAbrir().click()
    await tick()
    const body = api.postTerminalesNuevaTarea.mock.calls[0][0]
    expect(body).toMatchObject({ repo: '~/Proyectos/orq', tarea: '', ticket: 'ABC-123' })
    expect(body.rama).toBeUndefined()
  })

  it('el campo Rama muestra feature/<CLAVE> y queda deshabilitado', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    await escribir('input.ticket', 'ABC-123')
    const rama = q<HTMLInputElement>('input.rama')!
    expect(rama.value).toBe('feature/ABC-123')
    expect(rama.disabled).toBe(true)
  })

  it('un ticket mal formado muestra el error y no deja abrir', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    await escribir('input.ticket', 'SITE-0')
    expect(q('.warn')?.textContent).toContain('ABC-123')
    expect(botonAbrir().disabled).toBe(true)
  })

  it('el campo evita el zoom de iOS con 16px', () => {
    expect(fuente).toMatch(/input\.ticket[^}]*font-size: 16px/)
  })
})

describe('NuevaTerminalSheet: sumar pestaña a un grupo', () => {
  const GRUPOS = [
    { id: 'g1', nombre: 'Uno', carpeta: '~/Proyectos/orq' },
    { id: 'g2', nombre: 'Dos', carpeta: null },
  ]

  it('precarga el grupo y su carpeta, y abre sin tocar nada más', async () => {
    api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CARPETAS, grupos: GRUPOS })
    api.postTerminalesNueva.mockResolvedValue({ ok: true, espacio_id: 'g1', sesion_id: 'g1:p2' })
    grupoInicial.value = 'g1'
    await montar()
    expect(q<HTMLSelectElement>('select.sel')!.value).toBe('g1')
    expect(q('.carp[aria-pressed="true"] .nom')?.textContent).toBe('orq')
    expect(q('details.mas[open]')).toBeNull()
    expect(botonAbrir().disabled).toBe(false)
    botonAbrir().click()
    await tick()
    expect(api.postTerminalesNueva.mock.calls[0][0]).toMatchObject({ carpeta: '~/Proyectos/orq', grupo: 'g1' })
  })

  it('aunque el último modo haya sido tarea, abre en terminal', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CARPETAS, grupos: GRUPOS })
    grupoInicial.value = 'g1'
    await montar()
    expect(q('textarea.tarea')).toBeNull()
    expect(q<HTMLSelectElement>('select.sel')!.value).toBe('g1')
  })

  it('un grupo que ya no existe se ignora', async () => {
    api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CARPETAS, grupos: GRUPOS })
    grupoInicial.value = 'g9'
    await montar()
    expect(q<HTMLSelectElement>('select.sel')!.value).toBe('')
  })
})

describe('NuevaTerminalSheet: confiar en el setup del repo', () => {
  const CONFIANZA = {
    repo: '~/Proyectos/orq',
    base: 'main',
    origen: 'repo',
    setup_toml: 'script = "scripts/setup.sh"',
    setup_sha256: 'a'.repeat(64),
    script: 'scripts/setup.sh',
    script_contenido: '#!/bin/sh\necho <b>hola</b>',
    script_sha256: 'b'.repeat(64),
    copiar: ['secreto'],
    puertos: 5,
    docker: false,
  }
  const pide = () => new ApiError(409, 'Este repo prepara la copia con un script: revisalo antes de confiar', null, [], false, 'requiere_confianza', CONFIANZA)
  const boton = (txt: string) => [...document.body.querySelectorAll<HTMLButtonElement>('.conf button')].find((b) => b.textContent?.includes(txt))!

  async function abrirConTicket() {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    await montar()
    const el = q<HTMLInputElement>('input.ticket')!
    el.value = 'ABC-123'
    el.dispatchEvent(new Event('input'))
    await tick()
    botonAbrir().click()
    await tick()
  }

  it('un 409 requiere_confianza muestra el toml y el script como texto, sin interpretar el HTML', async () => {
    api.postTerminalesNuevaTarea.mockRejectedValueOnce(pide())
    await abrirConTicket()
    const conf = q('.conf')!
    expect(conf).not.toBeNull()
    expect(conf.textContent).toContain('scripts/setup.sh')
    expect(conf.textContent).toContain('echo <b>hola</b>')
    expect(conf.querySelector('b')).toBeNull()
    expect(q('.problem')).toBeNull()
    expect(fuente).not.toContain('v-html')
  })

  it('Confiar y abrir guarda la confianza y reintenta con el mismo id', async () => {
    api.postTerminalesNuevaTarea.mockRejectedValueOnce(pide())
    api.postTerminalesNuevaTareaConfiar.mockResolvedValue({ ok: true })
    await abrirConTicket()
    const primero = api.postTerminalesNuevaTarea.mock.calls[0][0]
    boton('Confiar y abrir').click()
    await tick()
    expect(api.postTerminalesNuevaTareaConfiar).toHaveBeenCalledWith({ repo: '~/Proyectos/orq', setup_sha256: 'a'.repeat(64), script_sha256: 'b'.repeat(64) })
    expect(api.postTerminalesNuevaTarea).toHaveBeenCalledTimes(2)
    expect(api.postTerminalesNuevaTarea.mock.calls[1][0].id).toBe(primero.id)
    expect(q('.conf')).toBeNull()
  })

  it('Confiar manda la base (commit) que mostró la tarjeta cuando la copia parte de otra rama', async () => {
    const sha = 'c'.repeat(40)
    api.postTerminalesNuevaTarea.mockRejectedValueOnce(new ApiError(409, 'revisalo', null, [], false, 'requiere_confianza', { ...CONFIANZA, base: sha }))
    api.postTerminalesNuevaTareaConfiar.mockResolvedValue({ ok: true })
    await abrirConTicket()
    boton('Confiar y abrir').click()
    await tick()
    expect(api.postTerminalesNuevaTareaConfiar).toHaveBeenCalledWith({ repo: '~/Proyectos/orq', setup_sha256: 'a'.repeat(64), script_sha256: 'b'.repeat(64), base: sha })
  })

  it('Cancelar no confía ni reintenta ni crea nada', async () => {
    api.postTerminalesNuevaTarea.mockRejectedValueOnce(pide())
    await abrirConTicket()
    boton('Cancelar').click()
    await tick()
    expect(api.postTerminalesNuevaTareaConfiar).not.toHaveBeenCalled()
    expect(api.postTerminalesNuevaTarea).toHaveBeenCalledTimes(1)
    expect(q('.conf')).toBeNull()
  })

  it('avisa que los puertos son fijos cuando la copia los trae así', async () => {
    api.postTerminalesNuevaTarea.mockResolvedValueOnce({ ok: true, pane_id: 'g1:p1', ruta: '/r', rama: 'feature/x', preparar: { puerto: 41000, puertos: 5, copiados: ['secreto'], omitidos: [], setup_pane_id: 'g1:p2', puertos_fijos: true } })
    await abrirConTicket()
    expect(document.body.textContent).toContain('los puertos son fijos')
    expect(document.body.textContent).toContain('41000')
  })
})

describe('NuevaTerminalSheet: partir de la rama de una sesión', () => {
  const agente = (pane_id: string, cwd: string, title: string) => ({ kind: 'claude', pane_id, cwd, title })
  const abrirModoTarea = async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    api.boardState.value = {
      board: {
        workspaces: [{ tabs: [{ agents: [agente('w1:p1', '/home/cc/Proyectos/orq', 'Sesión Uno'), agente('w3:p1', '/home/cc/Otro', 'Ajena')] }] }],
      },
    }
    await montar()
  }
  const clic = async (sel: string, texto: string) => {
    const b = [...document.body.querySelectorAll(sel)].find((x) => x.textContent?.includes(texto)) as HTMLElement
    b.click()
    await tick()
  }
  const escribir = async (texto: string) => {
    const ta = q<HTMLTextAreaElement>('textarea.tarea')!
    ta.value = texto
    ta.dispatchEvent(new Event('input'))
    await tick()
    return ta
  }

  it('por defecto no manda base', async () => {
    await abrirModoTarea()
    const ta = await escribir('algo')
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await tick()
    const body = api.postTerminalesNuevaTarea.mock.calls[0][0]
    expect(body.base).toBeUndefined()
    expect(body.base_pane).toBeUndefined()
  })

  it('lista solo las sesiones del repo y no deja abrir hasta elegir una', async () => {
    await abrirModoTarea()
    await escribir('algo')
    await clic('.seg button', 'Rama de una sesión')
    const sesiones = [...document.body.querySelectorAll('[aria-label="Sesión de la que parte"] .nom')].map((n) => n.textContent)
    expect(sesiones).toEqual(['Sesión Uno'])
    expect(botonAbrir().disabled).toBe(true)
    await clic('[aria-label="Sesión de la que parte"] .carp', 'Sesión Uno')
    expect(botonAbrir().disabled).toBe(false)
    expect(q<HTMLInputElement>('input.ticket')!.disabled).toBe(true)
  })

  it('manda base mi_rama y el pane elegido, sin rama ni ticket', async () => {
    await abrirModoTarea()
    await escribir('probar el borde')
    await clic('.seg button', 'Rama de una sesión')
    await clic('[aria-label="Sesión de la que parte"] .carp', 'Sesión Uno')
    botonAbrir().click()
    await tick()
    const body = api.postTerminalesNuevaTarea.mock.calls[0][0]
    expect(body).toMatchObject({ repo: '~/Proyectos/orq', tarea: 'probar el borde', base: 'mi_rama', base_pane: 'w1:p1' })
    expect(body.rama).toBeUndefined()
    expect(body.ticket).toBeUndefined()
  })

  it('sin sesiones en el repo lo dice', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    api.boardState.value = { board: null }
    await montar()
    await clic('.seg button', 'Rama de una sesión')
    expect(document.body.textContent).toContain('No hay sesiones de Claude abiertas en este repo.')
  })
})

describe('NuevaTerminalSheet: copias de trabajo', () => {
  const CON_COPIAS = [
    { ruta: '~/Proyectos/orq-wt', real: '/home/cc/Proyectos/orq-wt', nombre: 'orq-wt', repo: true, copia: true },
    ...CARPETAS,
  ]
  beforeEach(() => api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CON_COPIAS, grupos: [] }))

  const nombres = () => [...document.body.querySelectorAll('.carp .nom')].map((n) => n.textContent)

  it('en modo tarea no ofrece las copias ni las preselecciona', async () => {
    localStorage.setItem('orq.nuevaModo', 'tarea')
    localStorage.setItem('orq.nuevaRepo', '~/Proyectos/orq-wt')
    await montar()
    expect(nombres()).toEqual(['orq', 'acmekit'])
    expect(document.body.querySelector('.carp.on .nom')?.textContent).toBe('orq')
  })

  it('en modo terminal pone las copias al final bajo el título Copias', async () => {
    await montar()
    expect(nombres()).toEqual(['orq', 'acmekit', 'Documents', 'orq-wt'])
    expect(document.body.querySelector('.sub')?.textContent).toBe('Copias')
  })

  it('sin copias que mostrar no hay título Copias', async () => {
    api.getTerminalesCarpetas.mockResolvedValue({ carpetas: CARPETAS, grupos: [] })
    await montar()
    expect(document.body.querySelector('.sub')).toBeNull()
  })
})
