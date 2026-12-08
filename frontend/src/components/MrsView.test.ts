// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mr, MrsApi, MrsListado } from '../api/mrsApi'

vi.hoisted(() => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
})
vi.mock('../motion', async (orig) => ({ ...(await orig<typeof import('../motion')>()), isSoft: () => true, haptic: () => {} }))
vi.mock('../lib/viewport', () => ({ desktop: ref(false) }))
vi.mock('../state/session', () => ({ openSessionChat: vi.fn(), openSessionId: ref(null) }))
vi.mock('./MrCreateSheet.vue', () => ({ default: { name: 'MrCreateSheet', render: () => null } }))
vi.mock('./MrPinSheet.vue', () => ({ default: { name: 'MrPinSheet', render: () => null } }))
vi.mock('./MrReviewersSheet.vue', () => ({ default: { name: 'MrReviewersSheet', render: () => null } }))

const { cargarMrs, mrs, setMrsApi } = await import('../state/mrs')
const { default: MrsView } = await import('./MrsView.vue')

const mk = (iid: number, o: Partial<Mr> = {}): Mr => ({
  ref: `7:${iid}`, project_id: 7, iid, repo: 'g/tienda', repo_corto: 'tienda', titulo: `MR ${iid}`, rama: `feature/${iid}`, target: 'main',
  rol: 'autor', autor: { username: 'yo', nombre: 'Yo' }, draft: false, conflictos: false, estado_merge: '', puede_mergear: true,
  sha: 'a'.repeat(40), pipeline: { estado: 'ok', id: iid, url: '' },
  aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: false }, reviewers: [],
  hilos_sin_resolver: 0, comentarios_nuevos: 0, url: '', actualizado: '', creado: '',
  pausado: false, firma: `f${iid}`, necesita: [], ...o,
})
const listado = (items: Mr[]): MrsListado => ({ items, error: '', actualizado: 1, refrescando: false, disponible: true, habilitado: true, sesiones: {}, vigilar: true, vigilados: [] })

let actual: Mr[] = []
const falla = () => vi.fn(() => Promise.reject(new Error('no debería llamarse')))
function apiEspia(): MrsApi {
  return {
    listar: vi.fn(async () => listado(structuredClone(actual))),
    refrescar: falla(), aprobar: falla(), reintentar: falla(), reviewers: falla(), draft: falla(), pausar: falla(),
    vigilar: falla(), pedirActualizar: falla(), descartar: falla(), abrirSesion: falla(), mergear: falla(), cerrar: falla(),
    opciones: falla(), rama: falla(), redactar: falla(), crear: falla(),
  } as unknown as MrsApi
}

const NEC = { clave: 'pipeline:1', tipo: 'pipeline' as const, texto: 'Falló el pipeline' }
let api: MrsApi
const scroll = vi.fn()

beforeEach(async () => {
  Element.prototype.scrollIntoView = scroll
  actual = [mk(1, { necesita: [NEC] }), mk(2)]
  api = apiEspia()
  setMrsApi(api)
  mrs.resaltado = null
  mrs.filtro = 'todos'
  await cargarMrs(true)
})
afterEach(() => {
  document.body.innerHTML = ''
  scroll.mockReset()
})

const grupoDe = (w: ReturnType<typeof mount>, ref: string) => w.find(`[data-ref="${ref}"]`).attributes('data-grupo')

describe('MrsView (la bandeja)', () => {
  it('MrsView agrupa en Necesita algo y En camino', async () => {
    const w = mount(MrsView, { props: { visible: true }, attachTo: document.body })
    await nextTick()
    expect(w.text()).toContain('Necesita algo')
    expect(w.text()).toContain('En camino')
    expect(grupoDe(w, '7:1')).toBe('necesita')
    expect(grupoDe(w, '7:2')).toBe('camino')
    const orden = w.findAll('[data-ref]').map((e) => e.attributes('data-ref'))
    expect(orden).toEqual(['7:1', '7:2'])
    w.unmount()
  })

  it('no pide detalle al abrir', async () => {
    const w = mount(MrsView, { props: { visible: true }, attachTo: document.body })
    await nextTick()
    for (const [nombre, fn] of Object.entries(api)) {
      if (nombre !== 'listar') expect(fn, nombre).not.toHaveBeenCalled()
    }
    expect('detalle' in api).toBe(false)
    w.unmount()
  })

  it('mueve la fila entre grupos sin rearmar la lista', async () => {
    const w = mount(MrsView, { props: { visible: true }, attachTo: document.body })
    await nextTick()
    const antes = w.find('[data-ref="7:2"]').element
    actual = [mk(1, { necesita: [NEC] }), mk(2, { firma: 'g2', necesita: [{ clave: 'conflicto', tipo: 'conflicto', texto: 'Tiene conflictos' }] })]
    await cargarMrs(true)
    await nextTick()
    const despues = w.find('[data-ref="7:2"]')
    expect(despues.attributes('data-grupo')).toBe('necesita')
    expect(despues.element).toBe(antes)
    w.unmount()
  })

  it('resaltado hace scroll a la fila', async () => {
    const w = mount(MrsView, { props: { visible: true }, attachTo: document.body })
    await nextTick()
    mrs.resaltado = '7:2'
    await flushPromises()
    expect(scroll).toHaveBeenCalled()
    expect(scroll.mock.contexts.at(-1)).toBe(w.find('[data-ref="7:2"]').element)
    expect(scroll.mock.calls.at(-1)?.[0]).toMatchObject({ block: 'center' })
    expect(w.find('[data-ref="7:2"] .fila').classes()).toContain('resaltado')
    w.unmount()
  })
})
