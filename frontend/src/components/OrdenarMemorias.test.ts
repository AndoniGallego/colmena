// @vitest-environment jsdom
import { h } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemoriaEngram, PanoramaEngram } from '../api/engramOrdenApi'

const api = vi.hoisted(() => ({
  panorama: vi.fn(), buscar: vi.fn(), fijar: vi.fn(), revisada: vi.fn(), descartar: vi.fn(),
  archivar: vi.fn(), parecidas: vi.fn(), borrador: vi.fn(), juntar: vi.fn(),
}))
vi.mock('../api/engramOrdenApi', () => ({ httpEngramOrdenApi: api }))
vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }), haptic: () => {} }))
vi.mock('./Icon.vue', () => ({ default: { props: ['name'], render: () => h('i') } }))
vi.mock('./ConfirmSheet.vue', () => ({
  default: {
    props: ['open', 'title', 'confirmLabel', 'busy', 'busyLabel'],
    emits: ['confirm', 'cancel'],
    setup(props: any, { emit, slots }: any) {
      return () => (props.open
        ? h('div', { class: 'hoja' }, [h('h3', props.title), slots.default?.(), h('button', { class: 'ok', onClick: () => emit('confirm') }, props.confirmLabel)])
        : null)
    },
  },
}))

import OrdenarMemorias from './OrdenarMemorias.vue'

const m = (id: number, extra: Partial<MemoriaEngram> = {}): MemoriaEngram => ({
  id, titulo: `Memoria ${id}`, tipo: 'decision', fecha: '2026-11-20', extracto: `Texto ${id}`, fijada: false, ...extra,
})
const panorama = (p: Partial<PanoramaEngram> = {}): PanoramaEngram => ({
  total: 40, fijadas: [m(1, { titulo: 'Hablar en castellano', fijada: true })], vencidas: [m(2, { titulo: 'Puerto viejo' })],
  vencidas_total: 1, resumenes_viejos: 7, dias: 30, sugeridas: [m(3, { titulo: 'Regla de deploy', tipo: 'policy' })], ...p,
})

const boton = (w: ReturnType<typeof mount>, texto: string, dentro = '') =>
  w.findAll(`${dentro} button`).find((b) => b.text().trim() === texto)!

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset()
  api.panorama.mockResolvedValue(panorama())
  for (const f of [api.fijar, api.revisada, api.descartar]) f.mockResolvedValue(undefined)
})

describe('OrdenarMemorias', () => {
  it('muestra fijadas, sugeridas, para revisar y resúmenes viejos', async () => {
    const w = mount(OrdenarMemorias)
    await flushPromises()
    const t = w.text()
    expect(t).toContain('40 memorias')
    expect(t).toContain('Hablar en castellano')
    expect(t).toContain('Regla de deploy')
    expect(t).toContain('Puerto viejo')
    expect(t).toContain('7 resúmenes de sesión de más de 30 días')
  })

  it('desfijar, fijar una sugerida y «sigue valiendo» van a Engram y recargan', async () => {
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Desfijar', '.fijadas').trigger('click')
    await flushPromises()
    await boton(w, 'Fijar', '.sugeridas').trigger('click')
    await flushPromises()
    await boton(w, 'Sigue valiendo', '.vencidas').trigger('click')
    await flushPromises()
    expect(api.fijar.mock.calls).toEqual([[1, false], [3, true]])
    expect(api.revisada).toHaveBeenCalledWith(2)
    expect(api.panorama).toHaveBeenCalledTimes(4)
  })

  it('descartar pide confirmación antes de borrar', async () => {
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Descartar', '.vencidas').trigger('click')
    expect(api.descartar).not.toHaveBeenCalled()
    expect(w.find('.hoja').text()).toContain('Puerto viejo')
    await w.find('.hoja .ok').trigger('click')
    await flushPromises()
    expect(api.descartar).toHaveBeenCalledWith(2)
    expect(w.find('.hoja').exists()).toBe(false)
  })

  it('archivar resúmenes confirma, avisa cuántos y dónde quedó el respaldo', async () => {
    api.archivar.mockResolvedValue({ archivados: 7, respaldo: 'engram-20261203-120000.json' })
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Archivar', '.resumenes').trigger('click')
    expect(w.find('.hoja').text()).toContain('respaldo')
    await w.find('.hoja .ok').trigger('click')
    await flushPromises()
    expect(api.archivar).toHaveBeenCalledWith(30)
    expect(w.text()).toContain('Archivé 7')
    expect(w.text()).toContain('engram-20261203-120000.json')
  })

  it('busca parecidas, muestra el texto unido y junta solo al confirmar', async () => {
    api.parecidas.mockResolvedValue({ nota: '', grupos: [{ tema: 'Deploy', items: [m(4), m(5)] }] })
    const b = { titulo: 'Deploy unido', contenido: 'Los dos pasos juntos', tipo: 'decision', fingerprint: 'f1' }
    api.borrador.mockResolvedValue(b)
    api.juntar.mockResolvedValue(9)
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Buscar parecidas').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Deploy')
    await boton(w, 'Juntar', '.grupos').trigger('click')
    await flushPromises()
    expect(api.borrador).toHaveBeenCalledWith([4, 5])
    expect(w.find('.hoja').text()).toContain('Los dos pasos juntos')
    expect(api.juntar).not.toHaveBeenCalled()
    await w.find('.hoja .ok').trigger('click')
    await flushPromises()
    expect(api.juntar).toHaveBeenCalledWith([4, 5], b)
    expect(w.text()).not.toContain('Memoria 4')
  })

  it('el buscador encuentra cualquier memoria y deja fijarla', async () => {
    api.buscar.mockResolvedValue([m(8, { titulo: 'Tailscale cerrado' })])
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await w.find('input[type="search"]').setValue('tailscale')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(api.buscar).toHaveBeenCalledWith('tailscale')
    expect(w.find('.resultados').text()).toContain('Tailscale cerrado')
    await boton(w, 'Fijar', '.resultados').trigger('click')
    await flushPromises()
    expect(api.fijar).toHaveBeenCalledWith(8, true)
  })

  it('si Engram no responde, lo dice y deja reintentar', async () => {
    api.panorama.mockRejectedValueOnce(new Error('caído'))
    const w = mount(OrdenarMemorias)
    await flushPromises()
    expect(w.text()).toContain('No pude leer las memorias')
    await boton(w, 'Reintentar').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Hablar en castellano')
  })
  it('cada botón dice de qué memoria es', async () => {
    const w = mount(OrdenarMemorias)
    await flushPromises()
    expect(boton(w, 'Desfijar', '.fijadas').attributes('aria-label')).toBe('Desfijar «Hablar en castellano»')
    expect(boton(w, 'Fijar', '.sugeridas').attributes('aria-label')).toBe('Fijar «Regla de deploy»')
    expect(boton(w, 'Descartar', '.vencidas').attributes('aria-label')).toBe('Descartar «Puerto viejo»')
  })

  it('archivar dice de cuántos días son los resúmenes', async () => {
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await w.find('.resumenes button').trigger('click')
    expect(w.find('.hoja').text()).toContain('de más de 30 días')
  })

  it('muestra la nota de respaldo de las parecidas y del borrador', async () => {
    api.parecidas.mockResolvedValue({ nota: 'Lo hizo Claude porque Gemini falló', grupos: [{ tema: 'Deploy', items: [m(4), m(5)] }] })
    api.borrador.mockResolvedValue({ titulo: 'T', contenido: 'C', tipo: 'decision', fingerprint: 'f', nota: 'Lo hizo Claude porque Codex falló' })
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Buscar parecidas').trigger('click')
    await flushPromises()
    expect(w.find('.parecidas .nota-ia').text()).toBe('Lo hizo Claude porque Gemini falló')
    await boton(w, 'Juntar', '.grupos').trigger('click')
    await flushPromises()
    expect(w.find('.hoja .nota-ia').text()).toBe('Lo hizo Claude porque Codex falló')
  })

  it('la nota de una búsqueda no queda en la siguiente', async () => {
    api.parecidas.mockResolvedValueOnce({ nota: 'Lo hizo Claude porque Gemini falló', grupos: [] })
    api.parecidas.mockResolvedValueOnce({ nota: '', grupos: [] })
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Buscar parecidas').trigger('click')
    await flushPromises()
    expect(w.find('.parecidas .nota-ia').exists()).toBe(true)
    await boton(w, 'Buscar parecidas').trigger('click')
    await flushPromises()
    expect(w.find('.parecidas .nota-ia').exists()).toBe(false)
  })

  it('dos grupos con el mismo tema no se confunden', async () => {
    api.parecidas.mockResolvedValue({ nota: '', grupos: [
      { tema: 'Deploy', items: [m(10), m(11)] },
      { tema: 'Deploy', items: [m(12), m(13)] },
    ] })
    api.borrador.mockReturnValue(new Promise(() => {}))
    const w = mount(OrdenarMemorias)
    await flushPromises()
    await boton(w, 'Buscar parecidas').trigger('click')
    await flushPromises()
    const juntar = w.findAll('.grupo button')
    expect(juntar).toHaveLength(2)
    await juntar[1].trigger('click')
    expect(w.findAll('.grupo button').map((b) => b.text().trim())).toEqual(['Juntar', 'Armando…'])
  })

  it('si la memoria desaparece de la lista, el foco vuelve al título', async () => {
    const w = mount(OrdenarMemorias, { attachTo: document.body })
    await flushPromises()
    const b = boton(w, 'Descartar', '.vencidas')
    ;(b.element as HTMLElement).focus()
    await b.trigger('click')
    api.panorama.mockResolvedValue(panorama({ vencidas: [], vencidas_total: 0 }))
    await w.find('.hoja .ok').trigger('click')
    await flushPromises()
    expect(document.activeElement).toBe(w.find('.om-t').element)
    w.unmount()
  })
})
