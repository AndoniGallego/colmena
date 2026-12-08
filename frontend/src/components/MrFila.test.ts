// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { Mr } from '../api/mrsApi'

const mrs = reactive({ busy: null as string | null, busyRef: null as string | null, errFila: {} as Record<string, string>, okFila: {} as Record<string, string> })

vi.mock('../motion', () => ({ gsap: {}, haptic: () => {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }) }))
vi.mock('../state/mrs', () => ({ mrs }))
vi.mock('./MrAcciones.vue', () => ({ default: { name: 'MrAcciones', props: ['m', 'sesion'], template: '<div class="acc-mock" />' } }))

const { default: MrFila } = await import('./MrFila.vue')

const mk = (o: Partial<Mr> = {}): Mr => ({
  ref: '7:1', project_id: 7, iid: 1, repo: 'g/tienda', repo_corto: 'tienda', titulo: 'feat: cosa', rama: 'feature/x', target: 'main',
  rol: 'autor', autor: { username: 'yo', nombre: 'Yo' }, draft: false, conflictos: false, estado_merge: '', puede_mergear: true,
  sha: 'a'.repeat(40), pipeline: { estado: 'ok', id: 1, url: '' },
  aprobaciones: { dadas: 0, requeridas: 1, faltan: 1, por: [], yo: false, puedo: false }, reviewers: [],
  hilos_sin_resolver: 0, comentarios_nuevos: 0, url: 'https://gitlab.example/g/tienda/-/merge_requests/1', actualizado: '', creado: '',
  pausado: false, firma: 'f', necesita: [], ...o,
})

describe('MrFila', () => {
  it('fila sin sesión lo dice, trae la barra de acciones y muestra el error de la fila', async () => {
    const m = mk({ necesita: [{ clave: 'pipeline:9', tipo: 'pipeline', texto: 'Falló el pipeline' }, { clave: 'conflicto', tipo: 'conflicto', texto: 'Tiene conflictos' }] })
    const w = mount(MrFila, { props: { m, now: 0, sesion: null, resaltado: false } })
    expect(w.text()).toContain('tienda')
    expect(w.text()).toContain('!1')
    expect(w.text()).toContain('Falló el pipeline')
    expect(w.text()).toContain('+1')
    expect(w.text()).toContain('sin sesión')
    expect(w.find('.acc-mock').exists()).toBe(true)

    mrs.errFila['7:1'] = 'No hay copia local de este repo'
    await w.vm.$nextTick()
    expect(w.find('[role="alert"]').text()).toContain('No hay copia local de este repo')
  })

  it('con sesión dice dónde se trabaja; el revisor dice de quién es', async () => {
    const w = mount(MrFila, { props: { m: mk(), now: 0, sesion: { id: 's1', nombre: 'Tienda MR' }, resaltado: false } })
    expect(w.text()).toContain('en Tienda MR')

    const r = mount(MrFila, { props: { m: mk({ rol: 'revisor', autor: { username: 'ana', nombre: 'Ana Pérez' } }), now: 0, sesion: null, resaltado: false } })
    expect(r.text()).toContain('de Ana')
    expect(r.text()).not.toContain('sin sesión')
  })

  it('en camino dice el estado en una línea', () => {
    const corriendo = mount(MrFila, { props: { m: mk({ pipeline: { estado: 'corriendo', id: 2, url: '' }, aprobaciones: { dadas: 1, requeridas: 2, faltan: 1, por: [], yo: false, puedo: false } }), now: 0, sesion: null, resaltado: false } })
    expect(corriendo.text()).toContain('Pipeline corriendo · 1/2 aprobaciones')
    expect(corriendo.find('.punto').classes()).toContain('corriendo')
    const listo = mount(MrFila, { props: { m: mk({ aprobaciones: { dadas: 1, requeridas: 1, faltan: 0, por: [], yo: false, puedo: false } }), now: 0, sesion: null, resaltado: false } })
    expect(listo.text()).toContain('Listo para mergear')
    const draft = mount(MrFila, { props: { m: mk({ draft: true }), now: 0, sesion: null, resaltado: false } })
    expect(draft.text()).toContain('Draft')
  })

  it('con la app en inglés no queda castellano en la fila', async () => {
    const { i18n } = await import('../i18n')
    i18n.global.locale.value = 'en'
    try {
      const sin = mount(MrFila, { props: { m: mk(), now: 0, sesion: null, resaltado: false } }).text()
      expect(sin).toContain('no session')
      const con = mount(MrFila, { props: { m: mk(), now: 0, sesion: { id: 's1', nombre: 'Store MR' }, resaltado: false } }).text()
      expect(con).toContain('in Store MR')
      const rev = mount(MrFila, { props: { m: mk({ rol: 'revisor', autor: { username: 'ana', nombre: 'Ana Perez' } }), now: 0, sesion: null, resaltado: false } }).text()
      expect(rev).toContain('from Ana')
      const corriendo = mount(MrFila, { props: { m: mk({ pipeline: { estado: 'corriendo', id: 2, url: '' }, aprobaciones: { dadas: 1, requeridas: 2, faltan: 1, por: [], yo: false, puedo: false } }), now: 0, sesion: null, resaltado: false } }).text()
      expect(corriendo).toContain('Pipeline running · 1/2 approvals')
      const listo = mount(MrFila, { props: { m: mk({ aprobaciones: { dadas: 1, requeridas: 1, faltan: 0, por: [], yo: false, puedo: false } }), now: 0, sesion: null, resaltado: false } }).text()
      expect(listo).toContain('Ready to merge')
      const espera = mount(MrFila, { props: { m: mk({ pipeline: { estado: 'sin', id: 0, url: '' }, aprobaciones: { dadas: 0, requeridas: 0, faltan: 0, por: [], yo: false, puedo: false }, draft: false, conflictos: true }), now: 0, sesion: null, resaltado: false } }).text()
      expect(espera).toContain('Waiting for review')
      for (const t of [sin, con, rev, corriendo, listo, espera]) expect(t).not.toMatch(/sin sesión|Listo para|Esperando|aprobacion|corriendo/)
    } finally {
      i18n.global.locale.value = 'es'
    }
  })
})
