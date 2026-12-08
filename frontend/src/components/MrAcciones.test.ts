// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Mr } from '../api/mrsApi'

const f = vi.hoisted(() => ({
  descartar: vi.fn(), pedirPin: vi.fn(), aprobar: vi.fn(), marcarDraft: vi.fn(), reintentar: vi.fn(), pedirActualizacion: vi.fn(), pausar: vi.fn(),
  abrirSesion: vi.fn(), openSessionChat: vi.fn(),
}))
const mrs = reactive({ busy: null as string | null, busyRef: null as string | null })

vi.mock('../motion', () => ({ gsap: {}, haptic: () => {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }) }))
vi.mock('../state/mrs', () => ({ mrs, ...f }))
vi.mock('../state/session', () => ({ openSessionChat: f.openSessionChat }))

const { default: MrAcciones } = await import('./MrAcciones.vue')

const mk = (o: Partial<Mr> = {}): Mr => ({
  ref: '7:1', project_id: 7, iid: 1, repo: 'g/tienda', repo_corto: 'tienda', titulo: 'feat: cosa', rama: 'feature/x', target: 'main',
  rol: 'autor', autor: { username: 'yo', nombre: 'Yo' }, draft: false, conflictos: false, estado_merge: '', puede_mergear: true,
  sha: 'a'.repeat(40), pipeline: { estado: 'ok', id: 1, url: '' },
  aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: false }, reviewers: [],
  hilos_sin_resolver: 0, comentarios_nuevos: 0, url: 'https://gitlab.example/x', actualizado: '', creado: '',
  pausado: false, firma: 'f', necesita: [], ...o,
})

const ids = (w: ReturnType<typeof mount>) => w.findAll('[data-accion]').map((b) => b.attributes('data-accion'))
const boton = (w: ReturnType<typeof mount>, id: string) => w.find(`[data-accion="${id}"]`)

afterEach(() => {
  mrs.busy = null
  mrs.busyRef = null
  vi.clearAllMocks()
})

describe('MrAcciones', () => {
  it('todo a la vista, sin menú escondido', () => {
    const w = mount(MrAcciones, { props: { m: mk(), sesion: null } })
    expect(w.find('[aria-haspopup="menu"]').exists()).toBe(false)
    expect(ids(w)).toEqual(['sesion', 'draft', 'reviewers', 'pausar', 'copiar', 'cerrar'])
    expect(w.find('a[href="https://gitlab.example/x"]').exists()).toBe(true)
  })

  it('sin sesión pide abrirla; con sesión la abre y ofrece pedir actualización', async () => {
    const sin = mount(MrAcciones, { props: { m: mk(), sesion: null } })
    await boton(sin, 'sesion').trigger('click')
    expect(f.abrirSesion).toHaveBeenCalledWith('7:1')

    const con = mount(MrAcciones, { props: { m: mk(), sesion: { id: 's1', nombre: 'Tienda' } } })
    await boton(con, 'ver').trigger('click')
    expect(f.openSessionChat).toHaveBeenCalledWith('s1')
    await boton(con, 'pedir').trigger('click')
    expect(f.pedirActualizacion).toHaveBeenCalledWith('7:1')
  })

  it('Mergear aparece solo cuando se puede, y pide el PIN', async () => {
    expect(ids(mount(MrAcciones, { props: { m: mk(), sesion: null } }))).not.toContain('mergear')
    const listo = { aprobaciones: { dadas: 1, requeridas: 1, faltan: 0, por: [], yo: false, puedo: false } }
    expect(ids(mount(MrAcciones, { props: { m: mk({ ...listo, conflictos: true }), sesion: null } }))).not.toContain('mergear')
    expect(ids(mount(MrAcciones, { props: { m: mk({ ...listo, draft: true }), sesion: null } }))).not.toContain('mergear')
    const w = mount(MrAcciones, { props: { m: mk(listo), sesion: null } })
    await boton(w, 'mergear').trigger('click')
    expect(f.pedirPin).toHaveBeenCalledWith('mergear', '7:1')
  })

  it('Ya lo vi, Reintentar y Cerrar llaman a lo suyo', async () => {
    const w = mount(MrAcciones, { props: { m: mk({ necesita: [{ clave: 'pipeline:9', tipo: 'pipeline', texto: 'Falló' }], pipeline: { estado: 'fallo', id: 44, url: '' } }), sesion: null } })
    await boton(w, 'visto').trigger('click')
    expect(f.descartar).toHaveBeenCalledWith('7:1', 'pipeline:9')
    await boton(w, 'reintentar').trigger('click')
    expect(f.reintentar).toHaveBeenCalledWith('7:1', 44)
    await boton(w, 'cerrar').trigger('click')
    expect(f.pedirPin).toHaveBeenCalledWith('cerrar', '7:1')
  })

  it('el revisor aprueba y no ve lo del autor', async () => {
    const w = mount(MrAcciones, { props: { m: mk({ rol: 'revisor', aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: true } }), sesion: null } })
    expect(ids(w)).toEqual(['aprobar', 'pausar', 'copiar'])
    await boton(w, 'aprobar').trigger('click')
    expect(f.aprobar).toHaveBeenCalledWith('7:1', true)
  })

  it('en pausa la primaria es sacarlo de pausa', async () => {
    const w = mount(MrAcciones, { props: { m: mk({ pausado: true }), sesion: { id: 's1', nombre: 'T' } } })
    expect(ids(w)[0]).toBe('reanudar')
    expect(ids(w)).not.toContain('pausar')
    await boton(w, 'reanudar').trigger('click')
    expect(f.pausar).toHaveBeenCalledWith('7:1', false)
  })

  it('con una acción en curso en la fila, se apagan los botones y gira el que corre', async () => {
    mrs.busy = 'aprobar'
    mrs.busyRef = '7:1'
    const w = mount(MrAcciones, { props: { m: mk({ rol: 'revisor', aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: true } }), sesion: null } })
    expect(boton(w, 'aprobar').find('.spin').exists()).toBe(true)
    expect(boton(w, 'pausar').attributes('disabled')).toBeDefined()
    expect(boton(w, 'copiar').attributes('disabled')).toBeUndefined()
    await boton(w, 'aprobar').trigger('click')
    expect(f.aprobar).not.toHaveBeenCalled()
  })
})
