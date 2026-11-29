// @vitest-environment jsdom
import { h } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeIndice } from '../api/indiceApi'
import { indice, limpiarIndice, setIndiceApi } from '../state/indice'
import { avisosAccion, reiniciarAvisosAccion } from '../state/avisoAccion'
import { ApiError } from '../api/types'

vi.mock('../lib/useSheetSwipe', () => ({ useSheetSwipe: () => {} }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render() { return h('i', { class: 'icon', 'data-name': (this as any).name }) } } }))

import CambiosCommit from './CambiosCommit.vue'

enableAutoUnmount(afterEach)

const api = {
  estado: vi.fn(), archivo: vi.fn(), preparar: vi.fn(), sacar: vi.fn(), commit: vi.fn(), mensaje: vi.fn(), pedir: vi.fn(),
  descartar: vi.fn(), papelera: vi.fn(), restaurar: vi.fn(),
}
const est = (extra: Record<string, unknown> = {}) => normalizeIndice({
  repo: true, rama: 'feature/x', head: 'abc1234', firma: 'f1', protegida: false, bloqueo: '', tiene_precommit: false,
  staged: [{ path: 'src/a.ts', estado: 'M', adds: 2, dels: 1 }],
  unstaged: [{ path: 'src/b.ts', estado: 'M', adds: 3, dels: 0 }],
  nuevos: [{ path: 'n.txt', estado: 'A' }],
  ...extra,
})
const HUNKS = {
  path: 'src/b.ts', lado: 'unstaged', por_hunk: true, nuevo: false, binario: false, solo_lectura: false, truncado: false,
  hunks: [
    { id: 'aaaaaaaaaaaa', encabezado: '@@ -1,2 +1,3 @@', lineas: [' ctx', '+uno'], adds: 1, dels: 0 },
    { id: 'bbbbbbbbbbbb', encabezado: '@@ -20,2 +21,4 @@', lineas: [' ctx', '+dos', '+tres'], adds: 2, dels: 0 },
  ],
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset()
  api.estado.mockResolvedValue(est())
  api.archivo.mockResolvedValue(HUNKS)
  api.mensaje.mockResolvedValue({ borrador: 'feat(src): actualiza a.ts', propuesta: '' })
  api.descartar.mockResolvedValue('1700000000-abcdef012345')
  api.papelera.mockResolvedValue([])
  api.restaurar.mockResolvedValue(undefined)
  setIndiceApi(api)
  limpiarIndice()
  reiniciarAvisosAccion()
  document.body.innerHTML = ''
})

async function montar(props: Record<string, unknown> = {}) {
  const w = mount(CambiosCommit, { props: { sid: 's1', desktop: false, ...props }, attachTo: document.body })
  await flushPromises()
  return w
}

describe('CambiosCommit: grupos y archivos', () => {
  it('muestra los tres grupos con su cuenta y la barra resume', async () => {
    const w = await montar()
    const grupos = w.findAll('[data-test="grupo"]').map((g) => g.find('[data-test="grupo-titulo"]').text())
    expect(grupos).toEqual(['Preparados 1', 'Sin preparar 1', 'Nuevos 1'])
    expect(w.find('[data-test="barra-commit"]').text()).toContain('1 archivo preparado · 2 sin preparar')
  })

  it('tocar la casilla de un archivo sin preparar lo prepara entero', async () => {
    const w = await montar()
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/b.ts'))!
    const casilla = fila.find('[data-test="casilla"]')
    expect(casilla.attributes('aria-checked')).toBe('false')
    await casilla.trigger('click')
    await flushPromises()
    expect(api.preparar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/b.ts' }])
  })

  it('tocar la casilla de uno preparado lo saca', async () => {
    const w = await montar()
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/a.ts'))!
    expect(fila.find('[data-test="casilla"]').attributes('aria-checked')).toBe('true')
    await fila.find('[data-test="casilla"]').trigger('click')
    await flushPromises()
    expect(api.sacar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/a.ts' }])
  })

  it('abrir un archivo muestra sus partes y se prepara una sola', async () => {
    const w = await montar()
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/b.ts'))!
    await fila.find('[data-test="abrir"]').trigger('click')
    await flushPromises()
    expect(api.archivo).toHaveBeenCalledWith('s1', 'src/b.ts', 'unstaged')
    const partes = w.findAll('[data-test="hunk"]')
    expect(partes).toHaveLength(2)
    expect(partes[1].text()).toContain('+tres')
    await partes[1].find('[data-test="hunk-accion"]').trigger('click')
    await flushPromises()
    expect(api.preparar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/b.ts', hunks: ['bbbbbbbbbbbb'] }])
  })

  it('un archivo que va entero no ofrece partes sueltas', async () => {
    api.archivo.mockResolvedValue({ ...HUNKS, por_hunk: false })
    const w = await montar()
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/b.ts'))!
    await fila.find('[data-test="abrir"]').trigger('click')
    await flushPromises()
    expect(w.findAll('[data-test="hunk-accion"]')).toHaveLength(0)
    expect(w.text()).toContain('va entero')
  })

  it('con la sesión trabajando avisa que puede cambiar', async () => {
    const w = await montar({ status: 'working' })
    expect(w.find('[data-test="aviso-trabajando"]').exists()).toBe(true)
  })

  it('sin nada preparado, Commitear queda apagado', async () => {
    api.estado.mockResolvedValue(est({ staged: [] }))
    const w = await montar()
    expect(w.find('[data-test="abrir-commit"]').attributes('disabled')).toBeDefined()
  })
})

describe('CommitSheet', () => {
  it('arranca con el borrador, avisa sin hooks y commitea', async () => {
    api.commit.mockResolvedValue({ sha: 'abc1234', titulo: 'feat(src): actualiza a.ts', rama: 'feature/x' })
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    const ta = document.querySelector('[data-test="mensaje-commit"]') as HTMLTextAreaElement
    expect(ta.value).toBe('feat(src): actualiza a.ts')
    expect(document.body.textContent).toContain('sin pre-commit ni firma')
    ;(document.querySelector('[data-test="commitear"]') as HTMLButtonElement).click()
    await flushPromises()
    expect(api.commit).toHaveBeenCalledWith('s1', 'f1', 'feat(src): actualiza a.ts', undefined)
    expect(w.find('[data-test="commit-ok"]').text()).toContain('abc1234')
  })

  it('la propuesta de la sesión se puede usar', async () => {
    api.mensaje.mockResolvedValue({ borrador: 'feat: b', propuesta: 'fix(a): corrige a' })
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-test="usar-propuesta"]') as HTMLButtonElement).click()
    await flushPromises()
    expect((document.querySelector('[data-test="mensaje-commit"]') as HTMLTextAreaElement).value).toBe('fix(a): corrige a')
  })

  it('pedírselo a la sesión manda el pedido', async () => {
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-test="pedir-mensaje"]') as HTMLButtonElement).click()
    await flushPromises()
    expect(api.pedir).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('Pedido')
  })

  it('en una rama protegida el botón nombra la rama y la confirma', async () => {
    api.estado.mockResolvedValue(est({ rama: 'main', protegida: true }))
    api.commit.mockResolvedValue({ sha: 'abc1234', titulo: 't', rama: 'main' })
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    const btn = document.querySelector('[data-test="commitear"]') as HTMLButtonElement
    expect(btn.textContent).toContain('Commitear en main')
    btn.click()
    await flushPromises()
    expect(api.commit.mock.calls[0][3]).toBe('main')
  })

  it('en una rama protegida Ctrl+Enter no commitea sin pasar por el botón', async () => {
    api.estado.mockResolvedValue(est({ rama: 'main', protegida: true }))
    api.commit.mockResolvedValue({ sha: 'abc1234', titulo: 't', rama: 'main' })
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    const ta = document.querySelector('[data-test="mensaje-commit"]') as HTMLTextAreaElement
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await flushPromises()
    expect(api.commit).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(document.querySelector('[data-test="commitear"]'))
  })

  it('Commitear queda apagado hasta que llega el borrador', async () => {
    let soltar: (v: unknown) => void = () => {}
    api.mensaje.mockReturnValue(new Promise((r) => { soltar = r }))
    const w = await montar()
    indice.mensaje.borrador = 'feat: borrador de antes'
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    const btn = () => document.querySelector('[data-test="commitear"]') as HTMLButtonElement
    expect(btn().disabled).toBe(true)
    soltar({ borrador: 'feat(src): actualiza a.ts', propuesta: '' })
    await flushPromises()
    expect(btn().disabled).toBe(false)
  })

  it('al desmontar se limpia el estado de la pestaña', async () => {
    const w = await montar()
    expect(indice.data).not.toBeNull()
    w.unmount()
    expect(indice.data).toBeNull()
  })

  it('un título de más de 72 caracteres no deja commitear', async () => {
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    const ta = document.querySelector('[data-test="mensaje-commit"]') as HTMLTextAreaElement
    ta.value = 'x'.repeat(80)
    ta.dispatchEvent(new Event('input'))
    await flushPromises()
    expect((document.querySelector('[data-test="commitear"]') as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).toContain('80/72')
  })

  it('con un bloqueo (merge en curso) no deja commitear y dice por qué', async () => {
    api.estado.mockResolvedValue(est({ bloqueo: 'Hay un merge a medias: terminalo en la terminal' }))
    const w = await montar()
    await w.find('[data-test="abrir-commit"]').trigger('click')
    await flushPromises()
    expect((document.querySelector('[data-test="commitear"]') as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).toContain('merge a medias')
  })
})

describe('Descartar con papelera', () => {
  async function abrirB(w: Awaited<ReturnType<typeof montar>>) {
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/b.ts'))!
    await fila.find('[data-test="abrir"]').trigger('click')
    await flushPromises()
  }

  it('descartar una parte pide confirmar, descarta y ofrece Deshacer por 10 s', async () => {
    const w = await montar()
    await abrirB(w)
    const btn = () => w.findAll('[data-test="hunk"]')[1].find('[data-test="hunk-descartar"]')
    await btn().trigger('click')
    expect(api.descartar).not.toHaveBeenCalled()
    expect(btn().text()).toContain('¿Seguro?')
    await btn().trigger('click')
    await flushPromises()
    expect(api.descartar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/b.ts', hunks: ['bbbbbbbbbbbb'] }])
    const aviso = avisosAccion[avisosAccion.length - 1]
    expect(aviso.texto).toBe('Descarté una parte de b.ts')
    expect(aviso.accion?.label).toBe('Deshacer')
    aviso.tocar()
    await flushPromises()
    expect(api.restaurar).toHaveBeenCalledWith('s1', '1700000000-abcdef012345')
  })

  async function descartarB(w: Awaited<ReturnType<typeof montar>>) {
    await abrirB(w)
    await w.find('[data-test="descartar-archivo"]').trigger('click')
    await w.find('[data-test="descartar-archivo"]').trigger('click')
    await flushPromises()
    return avisosAccion[avisosAccion.length - 1]
  }

  it('Deshacer usa la sesión del descarte aunque Ando haya salido de Commitear', async () => {
    const w = await montar()
    const aviso = await descartarB(w)
    w.unmount()
    limpiarIndice()
    aviso.tocar()
    await flushPromises()
    expect(api.restaurar).toHaveBeenCalledWith('s1', '1700000000-abcdef012345')
  })

  it('Deshacer no pega en otra sesión ni se frena por ocupado', async () => {
    const w = await montar()
    const aviso = await descartarB(w)
    await w.setProps({ sid: 's2' })
    await flushPromises()
    indice.ocupado = true
    aviso.tocar()
    await flushPromises()
    expect(api.restaurar).toHaveBeenCalledTimes(1)
    expect(api.restaurar).toHaveBeenCalledWith('s1', '1700000000-abcdef012345')
  })

  it('si Deshacer falla se avisa aunque ya no esté en Commitear', async () => {
    api.restaurar.mockRejectedValue(new ApiError(409, 'No se puede deshacer: la sesión cambió esas líneas'))
    const w = await montar()
    const aviso = await descartarB(w)
    w.unmount()
    limpiarIndice()
    aviso.tocar()
    await flushPromises()
    expect(avisosAccion.map((a) => a.texto).join(' | ')).toContain('No se puede deshacer: la sesión cambió esas líneas')
  })

  it('lo preparado no ofrece descartar', async () => {
    api.archivo.mockResolvedValue({ ...HUNKS, path: 'src/a.ts', lado: 'staged' })
    const w = await montar()
    const fila = w.findAll('[data-test="archivo"]').find((f) => f.text().includes('src/a.ts'))!
    await fila.find('[data-test="abrir"]').trigger('click')
    await flushPromises()
    expect(w.findAll('[data-test="hunk-descartar"]')).toHaveLength(0)
    expect(w.find('[data-test="descartar-archivo"]').exists()).toBe(false)
  })

  it('descartar el archivo entero en dos toques', async () => {
    const w = await montar()
    await abrirB(w)
    const btn = () => w.find('[data-test="descartar-archivo"]')
    await btn().trigger('click')
    expect(api.descartar).not.toHaveBeenCalled()
    await btn().trigger('click')
    await flushPromises()
    expect(api.descartar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/b.ts' }])
    expect(avisosAccion.at(-1)?.texto).toBe('Descarté b.ts')
  })

  it('si descartar falla no hay Deshacer y se ve el motivo', async () => {
    api.descartar.mockRejectedValue(new Error('x'))
    const w = await montar()
    await abrirB(w)
    await w.find('[data-test="descartar-archivo"]').trigger('click')
    await w.find('[data-test="descartar-archivo"]').trigger('click')
    await flushPromises()
    expect(avisosAccion).toHaveLength(0)
    expect(w.text()).toContain('No pude descartar')
  })

  it('la papelera lista lo descartado y lo devuelve', async () => {
    api.papelera.mockResolvedValue([{
      id: '1700000000-abcdef012345', ts: Date.now() / 1000 - 600, rama: 'feature/x', sid: 's1', rutas: ['src/b.ts'],
      items: [{ path: 'src/b.ts', hunks: null, nuevo: false }], bytes: 10,
    }])
    const w = await montar()
    const pap = w.find('[data-test="papelera"]')
    expect(pap.text()).toContain('Papelera')
    await pap.find('[data-test="papelera-titulo"]').trigger('click')
    expect(pap.text()).toContain('src/b.ts')
    expect(pap.text()).toContain('hace 10 min')
    await pap.find('[data-test="papelera-devolver"]').trigger('click')
    await flushPromises()
    expect(api.restaurar).toHaveBeenCalledWith('s1', '1700000000-abcdef012345')
  })

  it('en PC la tecla d arma y la segunda d descarta el archivo abierto; Escape cancela', async () => {
    const w = await montar({ desktop: true })
    await abrirB(w)
    const sec = w.find('section.commit')
    await sec.trigger('keydown', { key: 'd' })
    expect(api.descartar).not.toHaveBeenCalled()
    expect(w.find('[data-test="descartar-archivo"]').text()).toContain('¿Seguro?')
    await sec.trigger('keydown', { key: 'Escape' })
    expect(w.find('[data-test="descartar-archivo"]').text()).not.toContain('¿Seguro?')
    await sec.trigger('keydown', { key: 'd' })
    await sec.trigger('keydown', { key: 'd' })
    await flushPromises()
    expect(api.descartar).toHaveBeenCalledWith('s1', 'f1', [{ path: 'src/b.ts' }])
  })
})
