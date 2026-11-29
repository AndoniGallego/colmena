// @vitest-environment jsdom
import { h } from 'vue'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { normalizeCambios, type Cambios } from '../api/cambiosApi'
import real from '../api/fixtures/cambios-real.json'

const { cambios, cargarCambios, cargarArchivo, elegirAlcance, elegirBase, revisarFirma, irAMr, mrDeSesion } = await vi.hoisted(async () => {
  const { reactive: rx } = await import('vue')
  const { vi: v } = await import('vitest')
  return {
    cambios: rx({ sid: '', data: null as unknown, loading: false, error: '', alcance: 'todo', nuevos: false, diffs: {} as Record<string, unknown> }),
    cargarCambios: v.fn(),
    cargarArchivo: v.fn(),
    elegirAlcance: v.fn(),
    elegirBase: v.fn(),
    revisarFirma: v.fn(),
    irAMr: v.fn(),
    mrDeSesion: v.fn(() => null as unknown),
  }
})

vi.mock('../state/cambios', () => {
  const reenviar = (f: unknown) => (...a: unknown[]) => (f as (...x: unknown[]) => unknown)(...a)
  return {
  cambios,
  cargarCambios: reenviar(cargarCambios),
  cargarArchivo: reenviar(cargarArchivo),
  elegirAlcance: reenviar(elegirAlcance),
  elegirBase: reenviar(elegirBase),
  revisarFirma: reenviar(revisarFirma),
  }
})
vi.mock('../state/mrs', () => ({ irAMr: (...a: unknown[]) => (irAMr as (...x: unknown[]) => void)(...a), mrDeSesion: (...a: unknown[]) => (mrDeSesion as (...x: unknown[]) => unknown)(...a) }))
vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))
vi.mock('./CambiosCommit.vue', () => ({ default: { props: ['sid', 'desktop', 'status'], render() { return h('div', { 'data-test': 'commitear-vista', 'data-sid': (this as any).sid }) } } }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon', 'data-name': (this as any).name }) } } }))

import CambiosView from './CambiosView.vue'
import formSrc from './DiffComentarioForm.vue?raw'
import sheetSrc from './DiffComentarioSheet.vue?raw'
import viewSrc from './CambiosView.vue?raw'
import { diffComentarios, pendientes, setComentariosApi, setPendientesApi, reiniciarPendientes } from '../state/diffComentarios'

const arch = (path: string, estado: string, adds: number, dels: number, extra: Partial<Cambios['archivos'][number]> = {}) => ({
  path, estado, adds, dels, binario: false, generado: false, viejo: '', submodulo: '', ...extra,
})
// Parte de la respuesta real del back (fixture que el back verifica) y pasa por normalizeCambios.
const base = (): Cambios => normalizeCambios({
  ...real,
  repo: true, rama: 'feature/x', head: 'abc1234', base: 'main', base_auto: true, base_automatica: 'main', alcance: 'todo', firma: 'f1', aviso: '',
  base_candidatas: [{ nombre: 'main', ref: 'refs/heads/main', propios: 2 }, { nombre: 'develop', ref: 'refs/heads/develop', propios: 5 }],
  sin_guardar: 1, commits_total: 2, archivos_total: 3, sin_seguimiento_total: 0,
  commits: [{ sha: 'abc1234', titulo: 'feat: uno' }, { sha: 'def5678', titulo: 'fix: dos' }],
  archivos: [arch('src/a.ts', 'M', 2, 1), arch('b.png', 'A', 0, 0, { binario: true }), arch('c.txt', 'D', 0, 4)],
})
const DIFFS = () => ({
  'src/a.ts': { diff: '@@ -1,2 +1,3 @@\n ctx\n-viejo\n+nuevo\n+otro', truncado: false, loading: false, error: '' },
  'c.txt': { diff: '@@ -1,1 +0,0 @@\n-x', truncado: true, loading: false, error: '' },
})

function montar(desktop: boolean, data: unknown = base(), status = 'idle') {
  cambios.sid = 's1'
  cambios.data = data
  return mount(CambiosView, { props: { sid: 's1', desktop, status }, attachTo: document.body })
}

enableAutoUnmount(afterEach)

beforeEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
  reiniciarPendientes()
  cargarCambios.mockReset()
  for (const f of [cargarArchivo, elegirAlcance, elegirBase, revisarFirma]) f.mockReset()
  setPendientesApi({ get: vi.fn().mockResolvedValue({ comentarios: [], op: '' }), put: vi.fn().mockResolvedValue(undefined) })
  irAMr.mockReset()
  mrDeSesion.mockReset().mockReturnValue(null)
  cambios.data = null
  cambios.error = ''
  cambios.loading = false
  cambios.alcance = 'todo'
  cambios.nuevos = false
  cambios.diffs = DIFFS()
})

describe('CambiosView estados', () => {
  it('no es un repo', () => {
    const w = montar(true, { ...base(), repo: false, archivos: [] })
    expect(w.text()).toContain('No es un repo git')
  })

  it('sin cambios respecto de la base', () => {
    const w = montar(true, { ...base(), archivos: [], commits: [], commits_total: 0, sin_guardar: 0 })
    expect(w.text()).toContain('Sin cambios respecto de main')
  })

  it('error', () => {
    cambios.error = 'La carpeta de la sesión no está entre las permitidas'
    const w = montar(true, null)
    expect(w.text()).toContain('La carpeta de la sesión no está entre las permitidas')
  })

  it('pide los cambios al abrir', () => {
    montar(true)
    expect(cargarCambios).toHaveBeenCalledWith('s1')
  })
})

describe('CambiosView pestaña Commitear', () => {
  it('Revisar es la de entrada; Commitear cambia la vista y vuelve', async () => {
    const w = montar(false)
    const tabs = w.findAll('[data-test="modo"]')
    expect(tabs.map((t) => t.text())).toEqual(['Revisar', 'Commitear'])
    expect(tabs[0].attributes('aria-selected')).toBe('true')
    expect(w.find('[data-test="commitear-vista"]').exists()).toBe(false)
    await tabs[1].trigger('click')
    expect(w.find('[data-test="commitear-vista"]').attributes('data-sid')).toBe('s1')
    expect(w.find('[data-test="diff"]').exists()).toBe(false)
    await w.findAll('[data-test="modo"]')[0].trigger('click')
    expect(w.find('[data-test="commitear-vista"]').exists()).toBe(false)
  })
})

describe('CambiosView encabezado', () => {
  it('rama, base, sin guardar; "Commits" abre la lista y tocar uno elige ese commit', async () => {
    const w = montar(true)
    expect(w.text()).toContain('feature/x')
    expect(w.get('[data-test="base"]').text()).toContain('main')
    expect(w.text()).toContain('sin guardar: 1 archivo')
    expect(w.text()).not.toContain('feat: uno')
    const commits = w.findAll('[role="radio"]').find((b) => b.text() === 'Commits')!
    await commits.trigger('click')
    expect(w.text()).toContain('feat: uno')
    expect(w.text()).toContain('abc1234')
    await w.findAll('[data-test="commit"]')[1].trigger('click')
    expect(elegirAlcance).toHaveBeenCalledWith('commit:def5678')
  })

  it('el alcance elegido manda a recargar; Todo se apaga sin base', async () => {
    const w = montar(true)
    await w.findAll('[role="radio"]').find((b) => b.text() === 'Sin commitear')!.trigger('click')
    expect(elegirAlcance).toHaveBeenCalledWith('sin_commitear')
    const sinBase = montar(true, { ...base(), base: '', alcance: 'sin_commitear' })
    expect(sinBase.findAll('[role="radio"]').find((b) => b.text() === 'Todo')!.attributes('disabled')).toBeDefined()
  })

  it('con alcance de un commit la cabecera dice cuál', () => {
    cambios.alcance = 'commit:def5678'
    const w = montar(true, { ...base(), alcance: 'commit:def5678' })
    expect(w.get('[data-test="commit-actual"]').text()).toContain('Commit def5678')
    expect(w.get('[data-test="commit-actual"]').text()).toContain('fix: dos')
  })

  it('en automática, la hoja marca la automática y no ofrece volver', async () => {
    const w = montar(true)
    await w.get('[data-test="base"]').trigger('click')
    await nextTick()
    const hoja = document.body.querySelector('[data-test="base-sheet"]') as HTMLElement
    const filas = [...hoja.querySelectorAll('[data-test="base-candidata"]')].map((e) => e.textContent ?? '')
    expect(filas.find((t) => t.includes('main'))).toContain('(automática)')
    expect(filas.find((t) => t.includes('develop'))).not.toContain('(automática)')
    expect(document.body.querySelector('[data-test="base-auto"]')).toBeNull()
  })

  it('la hoja de base lista candidatas con commits propios, marca la automática y vuelve a automática', async () => {
    const w = montar(true, normalizeCambios({ ...base(), base: 'develop', base_auto: false }))
    await w.get('[data-test="base"]').trigger('click')
    await nextTick()
    const hoja = document.body.querySelector('[data-test="base-sheet"]') as HTMLElement
    expect(hoja.textContent).toContain('main')
    const filas = [...hoja.querySelectorAll('[data-test="base-candidata"]')].map((e) => e.textContent ?? '')
    expect(filas.find((t) => t.includes('main'))).toContain('(automática)')
    expect(hoja.textContent).toContain('5 commits propios')
    ;(hoja.querySelectorAll('[data-test="base-candidata"]')[0] as HTMLElement).click()
    expect(elegirBase).toHaveBeenCalledWith('main')
    await w.get('[data-test="base"]').trigger('click')
    await nextTick()
    ;(document.body.querySelector('[data-test="base-auto"]') as HTMLElement).click()
    expect(elegirBase).toHaveBeenLastCalledWith(null)
  })

  it('aviso del servidor y "Hay cambios nuevos · Actualizar"', async () => {
    cambios.nuevos = true
    const w = montar(true, { ...base(), aviso: 'Hay 400 archivos nuevos sin seguimiento; ¿falta un .gitignore?' })
    expect(w.text()).toContain('¿falta un .gitignore?')
    expect(w.get('[data-test="nuevos"]').text()).toContain('Hay cambios nuevos')
    cargarCambios.mockClear()
    await w.get('[data-test="actualizar-nuevos"]').trigger('click')
    expect(cargarCambios).toHaveBeenCalledWith('s1', true)
  })

  it('al terminar un turno pide la firma (sin recargar); también al volver a la pestaña', async () => {
    const w = montar(true, base(), 'working')
    await w.setProps({ status: 'idle' })
    expect(revisarFirma).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(revisarFirma).toHaveBeenCalledTimes(2)
    expect(cargarCambios).toHaveBeenCalledTimes(1)
    w.unmount()
    document.dispatchEvent(new Event('visibilitychange'))
    expect(revisarFirma).toHaveBeenCalledTimes(2)
  })

  it('Actualizar refresca', async () => {
    const w = montar(true)
    cargarCambios.mockClear()
    await w.get('[data-test="actualizar"]').trigger('click')
    expect(cargarCambios).toHaveBeenCalledWith('s1', true)
  })

  it('Ver MR solo si la sesión tiene uno', async () => {
    expect(montar(true).find('[data-test="ver-mr"]').exists()).toBe(false)
    mrDeSesion.mockReturnValue({ ref: '1:2' })
    const w = montar(true)
    await w.get('[data-test="ver-mr"]').trigger('click')
    expect(irAMr).toHaveBeenCalledWith('1:2')
  })
})

describe('CambiosView en pantalla ancha', () => {
  it('lista los archivos con +/− y muestra el diff del primero con números de línea', () => {
    const w = montar(true)
    const items = w.findAll('[data-test="archivo"]')
    expect(items).toHaveLength(3)
    expect(items[0].text()).toContain('src/a.ts')
    expect(items[0].text()).toContain('+2')
    expect(items[0].text()).toContain('−1')
    const lineas = w.findAll('[data-test="linea"]')
    expect(lineas.map((l) => l.classes())).toContainEqual(expect.arrayContaining(['add']))
    expect(lineas.map((l) => l.classes())).toContainEqual(expect.arrayContaining(['del']))
    expect(w.get('[data-test="diff"]').text()).toContain('nuevo')
    expect(w.findAll('[data-test="num-b"]').map((n) => n.text())).toEqual(expect.arrayContaining(['2', '3']))
  })

  it('generados al final y plegados; "y N más" si la lista vino recortada; renombre y submódulo', async () => {
    const d = base()
    d.archivos = [arch('package-lock.json', 'M', 40, 2, { generado: true }), arch('nuevo.ts', 'R', 1, 0, { viejo: 'viejo.ts' }), arch('sub', 'S', 0, 0, { submodulo: 'de abc1234 a def5678' })]
    d.archivos_total = 1200
    const w = montar(true, d)
    expect(w.findAll('[data-test="archivo"]').map((a) => a.text())).toEqual([expect.stringContaining('viejo.ts → nuevo.ts'), expect.stringContaining('de abc1234 a def5678')])
    await w.get('[data-test="generados"]').trigger('click')
    expect(w.findAll('[data-test="archivo"]')).toHaveLength(3)
    expect(w.get('[data-test="mas"]').text()).toBe('y 1197 más')
  })

  it('pide el diff del archivo elegido; esqueleto mientras carga y Reintentar si falla', async () => {
    cambios.diffs = {}
    const w = montar(true)
    expect(cargarArchivo).toHaveBeenCalledWith('src/a.ts')
    expect(w.findAll('[data-test="esqueleto"] .hueso')).toHaveLength(6)
    cambios.diffs = { 'src/a.ts': { diff: '', truncado: false, loading: false, error: 'No pude leer el diff' } }
    await nextTick()
    expect(w.get('[data-test="diff"]').text()).toContain('No pude leer el diff')
    await w.get('[data-test="reintentar"]').trigger('click')
    expect(cargarArchivo).toHaveBeenLastCalledWith('src/a.ts', true)
  })

  it('si se descarta la carga del archivo actual, lo vuelve a pedir', async () => {
    cambios.diffs = { 'src/a.ts': { diff: '', truncado: false, loading: true, error: '' } }
    montar(true)
    expect(cargarArchivo).not.toHaveBeenCalled()
    delete (cambios.diffs as Record<string, unknown>)['src/a.ts']
    await nextTick()
    expect(cargarArchivo).toHaveBeenCalledWith('src/a.ts')
  })

  it('‹ › van al archivo anterior y al siguiente', async () => {
    const w = montar(true)
    expect(w.get('[data-test="anterior"]').attributes('disabled')).toBeDefined()
    await w.get('[data-test="siguiente"]').trigger('click')
    expect(w.get('[data-test="archivo"][aria-current="true"]').text()).toContain('b.png')
    await w.get('[data-test="anterior"]').trigger('click')
    expect(w.get('[data-test="archivo"][aria-current="true"]').text()).toContain('src/a.ts')
  })

  it('j y k cambian de archivo', async () => {
    const w = montar(true)
    await w.get('.cambios').trigger('keydown', { key: 'j' })
    expect(w.get('[data-test="archivo"][aria-current="true"]').text()).toContain('b.png')
    expect(w.text()).toContain('Binario')
    await w.get('.cambios').trigger('keydown', { key: 'j' })
    expect(w.get('[data-test="diff"]').text()).toContain('recortado')
    await w.get('.cambios').trigger('keydown', { key: 'k' })
    await w.get('.cambios').trigger('keydown', { key: 'k' })
    expect(w.get('[data-test="archivo"][aria-current="true"]').text()).toContain('src/a.ts')
  })
})

describe('CambiosView en celu', () => {
  it('muestra la lista y el diff recién al tocar un archivo; Volver regresa a la lista', async () => {
    const w = montar(false)
    expect(w.find('[data-test="diff"]').exists()).toBe(false)
    await w.findAll('[data-test="archivo"]')[0].trigger('click')
    expect(w.get('[data-test="diff"]').text()).toContain('nuevo')
    expect(w.findAll('[data-test="archivo"]')).toHaveLength(0)
    await w.get('[data-test="volver-lista"]').trigger('click')
    expect(w.find('[data-test="diff"]').exists()).toBe(false)
    expect(w.findAll('[data-test="archivo"]')).toHaveLength(3)
  })

  it('las líneas van ajustadas por defecto, con opción "Sin ajustar"', async () => {
    const w = montar(false)
    await w.findAll('[data-test="archivo"]')[0].trigger('click')
    expect(w.get('.lineas').classes()).toContain('ajustar')
    await w.get('[data-test="ajustar"]').trigger('click')
    expect(w.get('.lineas').classes()).not.toContain('ajustar')
  })
})

const marcar = (w: ReturnType<typeof montar>, i: number) => w.findAll('[data-test="marcar"]')[i].trigger('click')
// líneas elegibles del diff de a.ts: 0 ctx(b1) · 1 del(a2) · 2 add(b2) · 3 add(b3)

describe('CambiosView comentarios en pantalla ancha', () => {
  it('el encabezado del hunk no se puede marcar', () => {
    const w = montar(true)
    expect(w.findAll('[data-test="linea"]')).toHaveLength(5)
    expect(w.findAll('[data-test="marcar"]')).toHaveLength(4)
  })

  it('tocar el número marca, otro toque extiende y aparece "Comentar"', async () => {
    const w = montar(true)
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(false)
    await marcar(w, 2)
    expect(w.get('[data-test="barra-comentar"]').text()).toContain('Comentar L2')
    expect(w.findAll('[data-test="linea"]').filter((l) => l.attributes('aria-selected') === 'true')).toHaveLength(1)
    await marcar(w, 3)
    expect(w.get('[data-test="barra-comentar"]').text()).toContain('Comentar L2-3')
    await w.get('[data-test="limpiar-seleccion"]').trigger('click')
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(false)
  })

  it('en escritorio un clic en el texto de la línea también marca', async () => {
    const w = montar(true)
    await w.findAll('[data-test="linea"]')[3].get('.txt').trigger('click')
    expect(w.get('[data-test="barra-comentar"]').text()).toContain('Comentar L2')
  })

  it('el formulario va debajo de la línea, agrega y suma al contador de "Mandar a la sesión"', async () => {
    const w = montar(true)
    expect(w.find('[data-test="mandar"]').exists()).toBe(false)
    await marcar(w, 2)
    await marcar(w, 3)
    await w.get('[data-test="comentar"]').trigger('click')
    expect(w.get('[data-test="comentario-form"]').text()).toContain('L2-3')
    const ta = w.get('[data-test="comentario-texto"]')
    await ta.setValue('renombrá esto')
    await w.get('[data-test="comentario-agregar"]').trigger('click')
    expect(w.find('[data-test="comentario-form"]').exists()).toBe(false)
    expect(pendientes('s1')).toMatchObject([{ path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 3, fragmento: 'nuevo\notro', texto: 'renombrá esto' }])
    expect(w.get('[data-test="mandar"]').text()).toContain('Mandar a la sesión (1)')
    expect(w.findAll('[data-test="linea"]').some((l) => l.classes().includes('comentada'))).toBe(true)
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(false)
  })

  it('Shift+clic extiende el rango, "c" abre el formulario y Esc limpia la selección', async () => {
    const w = montar(true)
    await marcar(w, 2)
    await w.findAll('[data-test="marcar"]')[2].trigger('click', { shiftKey: true })
    expect(w.get('[data-test="barra-comentar"]').text()).toContain('Comentar L2')
    await w.findAll('[data-test="marcar"]')[3].trigger('click', { shiftKey: true })
    expect(w.get('[data-test="barra-comentar"]').text()).toContain('Comentar L2-3')
    await w.get('.cambios').trigger('keydown', { key: 'Escape' })
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(false)
    await marcar(w, 3)
    await w.get('.cambios').trigger('keydown', { key: 'c' })
    expect(w.get('[data-test="comentario-form"]').text()).toContain('L3')
  })

  it('Agregar está deshabilitado sin texto; Ctrl+Enter agrega y Esc cancela', async () => {
    const w = montar(true)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    expect(w.get('[data-test="comentario-agregar"]').attributes('disabled')).toBeDefined()
    await w.get('[data-test="comentario-texto"]').setValue('hola')
    await w.get('[data-test="comentario-texto"]').trigger('keydown', { key: 'Enter', ctrlKey: true })
    expect(pendientes('s1')).toHaveLength(1)
    await marcar(w, 3)
    await w.get('[data-test="comentar"]').trigger('click')
    await w.get('[data-test="comentario-texto"]').trigger('keydown', { key: 'Escape' })
    expect(w.find('[data-test="comentario-form"]').exists()).toBe(false)
    expect(pendientes('s1')).toHaveLength(1)
  })

  it('Mandar a la sesión llama a la API con el body esperado, vacía la lista y avisa', async () => {
    const api = vi.fn().mockResolvedValue({ ok: true, enviados: 1 })
    setComentariosApi(api)
    const w = montar(true)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    await w.get('[data-test="comentario-texto"]').setValue('mejor otro nombre')
    await w.get('[data-test="comentario-agregar"]').trigger('click')
    await w.get('[data-test="mandar"]').trigger('click')
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1))
    expect(api.mock.calls[0][0]).toBe('s1')
    expect(api.mock.calls[0][1].comentarios).toEqual([
      { path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: 'nuevo', texto: 'mejor otro nombre' },
    ])
    expect(api.mock.calls[0][1]).toMatchObject({ head: 'abc1234', base: 'main', alcance: 'todo' })
    await vi.waitFor(() => expect(w.text()).toContain('Comentarios mandados'))
    expect(w.find('[data-test="mandar"]').exists()).toBe(false)
  })

  it('si el servidor rechaza, muestra el detalle y deja la lista intacta', async () => {
    const { ApiError } = await import('../api/types')
    setComentariosApi(vi.fn().mockRejectedValue(new ApiError(409, 'Ese archivo ya no está entre los cambios: tocá Actualizar')))
    const w = montar(true)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    await w.get('[data-test="comentario-texto"]').setValue('x')
    await w.get('[data-test="comentario-agregar"]').trigger('click')
    await w.get('[data-test="mandar"]').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('tocá Actualizar'))
    expect(pendientes('s1')).toHaveLength(1)
  })

  it('con la sesión trabajando avisa que lo lee al terminar', async () => {
    setComentariosApi(vi.fn().mockResolvedValue({ ok: true, enviados: 1 }))
    diffComentarios.porSesion = { s1: [{ id: 'c1', path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: 'nuevo', texto: 'x' }] }
    const w = montar(true, base(), 'working')
    expect(w.get('[data-test="mandar"]').text()).toContain('la lee al terminar')
    await w.get('[data-test="mandar"]').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Mandado: lo lee cuando termine'))
  })

  it('sesión bloqueada: explica que espera una aprobación y no pierde nada', async () => {
    const { ApiError } = await import('../api/types')
    setComentariosApi(vi.fn().mockRejectedValue(new ApiError(409, 'La sesión espera una respuesta')))
    diffComentarios.porSesion = { s1: [{ id: 'c1', path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: 'nuevo', texto: 'x' }] }
    const w = montar(true, base(), 'blocked')
    await w.get('[data-test="mandar"]').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('La sesión espera que apruebes algo en la terminal; mandalos después'))
    expect(pendientes('s1')).toHaveLength(1)
  })

  it('sesión cerrada: ofrece copiar los comentarios', async () => {
    const { ApiError } = await import('../api/types')
    setComentariosApi(vi.fn().mockRejectedValue(new ApiError(404, 'Esa sesión ya no está abierta')))
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    diffComentarios.porSesion = { s1: [{ id: 'c1', path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: 'nuevo', texto: 'x' }] }
    const w = montar(true)
    await w.get('[data-test="mandar"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-test="copiar-comentarios"]').exists()).toBe(true))
    await w.get('[data-test="copiar-comentarios"]').trigger('click')
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('Ando revisó tus cambios (contra main, con lo sin commitear)')
  })

  it('un repo que no se lee por seguridad lo dice en lenguaje simple', () => {
    const w = montar(true, normalizeCambios({ ...real, repo: false, aviso: 'Este repo usa una configuración de git que Colmena no lee por seguridad', archivos: [], commits: [] }))
    expect(w.text()).toContain('Este repo usa una configuración de git que Colmena no lee por seguridad')
  })

  it('los que ya no encajan se marcan "Ya no está en el diff", no se borran y frenan Mandar', async () => {
    diffComentarios.porSesion = {
      s1: [
        { id: 'c1', path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: 'nuevo', texto: 'ok' },
        { id: 'c2', path: 'src/a.ts', lado: 'nuevo', desde: 9, hasta: 9, fragmento: 'esto ya no está', texto: 'viejo' },
        { id: 'c3', path: 'se-fue.ts', lado: 'nuevo', desde: 1, hasta: 1, fragmento: '', texto: 'otro' },
      ],
    }
    const w = montar(true)
    expect(w.text()).toContain('2 comentarios ya no están en el diff')
    expect(w.get('[data-test="mandar"]').attributes('disabled')).toBeDefined()
    await w.get('[data-test="ver-comentarios"]').trigger('click')
    await nextTick()
    expect(document.body.querySelectorAll('[data-test="ya-no-esta"]')).toHaveLength(2)
    expect(pendientes('s1')).toHaveLength(3)
  })

  it('con más de 10 pendientes, el botón, el largo y lo que no encaja miran solo la tanda que se manda', async () => {
    const api = vi.fn().mockResolvedValue({ ok: true, enviados: 10 })
    setComentariosApi(api)
    const ok = (i: number) => ({ id: `c${i}`, path: 'src/a.ts', lado: 'nuevo' as const, desde: 2, hasta: 2, fragmento: 'nuevo', texto: `ok ${i}` })
    diffComentarios.porSesion = {
      s1: [
        ...Array.from({ length: 10 }, (_, i) => ok(i)),
        ...Array.from({ length: 4 }, (_, i) => ({ ...ok(20 + i), texto: 'x'.repeat(1000) })),
        { id: 'c30', path: 'se-fue.ts', lado: 'nuevo', desde: 1, hasta: 1, fragmento: '', texto: 'otro' },
      ],
    }
    const w = montar(true)
    const boton = w.get('[data-test="mandar"]')
    expect(boton.text()).toContain('Mandar a la sesión (10 de 15)')
    expect(boton.attributes('disabled')).toBeUndefined()
    expect(w.text()).not.toContain('Es mucho para un solo mensaje')
    expect(w.text()).not.toContain('ya no está en el diff')
    await boton.trigger('click')
    await vi.waitFor(() => expect(api).toHaveBeenCalledTimes(1))
    expect(api.mock.calls[0][1].comentarios).toHaveLength(10)
  })

  it('"Mandar" se deshabilita antes de pasar los 4000 caracteres', async () => {
    const w = montar(true)
    for (let i = 0; i < 5; i++) {
      await marcar(w, 2)
      await w.get('[data-test="comentar"]').trigger('click')
      await w.get('[data-test="comentario-texto"]').setValue('z'.repeat(1000))
      await w.get('[data-test="comentario-agregar"]').trigger('click')
    }
    expect(pendientes('s1')).toHaveLength(5)
    expect(w.get('[data-test="mandar"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('mandá menos comentarios')
  })

  it('"Ver comentarios" lista, edita y borra antes de mandar', async () => {
    const w = montar(true)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    await w.get('[data-test="comentario-texto"]').setValue('uno')
    await w.get('[data-test="comentario-agregar"]').trigger('click')
    await w.get('[data-test="ver-comentarios"]').trigger('click')
    await nextTick()
    const lista = document.body.querySelector('[data-test="comentarios-lista"]') as HTMLElement
    expect(lista.textContent).toContain('src/a.ts')
    expect(lista.textContent).toContain('uno')
    ;(document.body.querySelector('[data-test="comentario-quitar"]') as HTMLElement).click()
    await nextTick()
    expect(pendientes('s1')).toHaveLength(0)
  })

  it('los comentarios de otro archivo no marcan líneas de este', async () => {
    diffComentarios.porSesion = { s1: [{ id: 'c1', path: 'otro.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: '', texto: 'x' }] }
    const w = montar(true)
    expect(w.findAll('[data-test="linea"]').some((l) => l.classes().includes('comentada'))).toBe(false)
    expect(w.get('[data-test="mandar"]').text()).toContain('(1)')
  })
})

describe('CambiosView comentarios en celu', () => {
  it('el formulario sale como hoja inferior con el fragmento, y el botón Mandar está en la barra del visor', async () => {
    const w = montar(false)
    await w.findAll('[data-test="archivo"]')[0].trigger('click')
    expect(w.find('[data-test="comentario-form"]').exists()).toBe(false)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    await nextTick()
    const hoja = document.body.querySelector('[data-test="comentario-sheet"]') as HTMLElement
    expect(hoja).not.toBeNull()
    expect(hoja.textContent).toContain('nuevo')
    const ta = hoja.querySelector('[data-test="comentario-texto"]') as HTMLTextAreaElement
    ta.value = 'desde el celu'
    ta.dispatchEvent(new Event('input'))
    await nextTick()
    ;(hoja.querySelector('[data-test="comentario-agregar"]') as HTMLElement).click()
    await nextTick()
    expect(pendientes('s1')[0].texto).toBe('desde el celu')
    expect(w.get('.vh [data-test="mandar"]').text()).toContain('(1)')
  })
})

const regla = (src: string, sel: string) => new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(src)?.[1] ?? ''

describe('CambiosView comentarios: detalles de CSS que no se ven en jsdom', () => {
  it('el textarea del formulario tiene font-size 16px (evita el zoom de iOS)', () => {
    expect(regla(formSrc, '.texto')).toMatch(/font-size:\s*16px/)
  })
  it('la columna de números queda pegada a la izquierda dentro del scroll horizontal', () => {
    const r = regla(viewSrc, '.gut')
    expect(r).toMatch(/position:\s*sticky/)
    expect(r).toMatch(/left:\s*0/)
  })
  it('la marca de comentario y el borde de la selección se ven sobre el número de línea opaco', () => {
    expect(regla(viewSrc, '.ln.comentada .gut')).toMatch(/box-shadow:\s*inset 3px 0 0/)
    expect(regla(viewSrc, '.ln.sel .gut')).toMatch(/box-shadow:\s*(inset|var\(--sombra-aro)/)
  })
  it('la hoja tiene scroll interno y se acota a lo visible cuando el teclado la achica', () => {
    const r = regla(sheetSrc, '.dcs')
    expect(r).toMatch(/overflow-y:\s*auto/)
    expect(r).toMatch(/overscroll-behavior:\s*contain/)
    expect(r).toMatch(/max-height:[^;]*100%/)
  })
})

describe('CambiosView comentarios: un solo botón Mandar por pantalla en celu', () => {
  it('en la lista y en el visor hay exactamente uno', async () => {
    diffComentarios.porSesion = { s1: [{ id: 'c1', path: 'src/a.ts', lado: 'nuevo', desde: 2, hasta: 2, fragmento: '', texto: 'x' }] }
    const w = montar(false)
    expect(w.findAll('[data-test="mandar"]')).toHaveLength(1)
    expect(w.findAll('[data-test="ver-comentarios"]')).toHaveLength(1)
    await w.findAll('[data-test="archivo"]')[0].trigger('click')
    expect(w.findAll('[data-test="mandar"]')).toHaveLength(1)
    expect(w.findAll('[data-test="ver-comentarios"]')).toHaveLength(1)
  })
})

describe('CambiosView comentarios: Actualizar con el diff cambiado', () => {
  const cambiado = () => ({ ...DIFFS(), 'src/a.ts': { diff: '@@ -1,2 +1,2 @@\n ctx\n+distinto', truncado: false, loading: false, error: '' } })

  it('limpia la selección', async () => {
    const w = montar(true)
    await marcar(w, 2)
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(true)
    cambios.diffs = cambiado()
    await nextTick()
    expect(w.find('[data-test="barra-comentar"]').exists()).toBe(false)
    expect(w.findAll('[data-test="linea"]').some((l) => l.attributes('aria-selected') === 'true')).toBe(false)
  })

  it('con el formulario abierto conserva el texto escrito', async () => {
    const w = montar(true)
    await marcar(w, 2)
    await w.get('[data-test="comentar"]').trigger('click')
    await w.get('[data-test="comentario-texto"]').setValue('no lo pierdas')
    cambios.diffs = cambiado()
    await nextTick()
    expect((w.get('[data-test="comentario-texto"]').element as HTMLTextAreaElement).value).toBe('no lo pierdas')
    expect(w.findAll('[data-test="linea"]').some((l) => l.attributes('aria-selected') === 'true')).toBe(false)
  })
})
