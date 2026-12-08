// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getIas, putIas, putContexto } = vi.hoisted(() => ({ getIas: vi.fn(), putIas: vi.fn(), putContexto: vi.fn() }))
vi.mock('../api/iasApi', () => ({ getIas, putIas, putContexto }))

import IasSection from './IasSection.vue'
import { ApiError } from '../api/types'
import { i18n } from '../i18n'
import type { EstadoIas } from '../lib/ias'

i18n.global.locale.value = 'es'

const estado = (): EstadoIas => ({
  trabajos: {
    obrera: { ia: 'cursor', modelo: '' },
    revisor: { ia: 'claude', modelo: '' },
    reunion: { ia: 'claude', modelo: '' },
    mrs: { ia: 'claude', modelo: '' },
    memorias: { ia: 'claude', modelo: '' },
  },
  ias: [
    { id: 'claude', nombre: 'Claude', instalada: true, logueada: true, obrera: true, probada: true, contexto_soporta: ['avisa', 'compacta'] },
    { id: 'cursor', nombre: 'Cursor', instalada: true, logueada: null, obrera: true, probada: true, contexto_soporta: [] },
    { id: 'codex', nombre: 'Codex', instalada: true, logueada: null, obrera: true, probada: false, contexto_soporta: ['compacta'] },
    { id: 'gemini', nombre: 'Gemini', instalada: true, logueada: null, obrera: false, probada: false, contexto_soporta: [] },
  ],
  modelos: { claude: ['haiku', 'sonnet', 'opus'], cursor: [], codex: ['gpt-5-codex'], gemini: ['gemini-2.5-pro'] },
  contexto: { claude: { avisa: null, compacta: null }, cursor: {}, codex: { compacta: null }, gemini: {} },
})

beforeEach(() => {
  getIas.mockReset()
  putIas.mockReset()
  putContexto.mockReset()
  getIas.mockResolvedValue(estado())
})

const montar = async () => {
  const w = mount(IasSection, { attachTo: document.body })
  await flushPromises()
  return w
}
const fila = (w: Awaited<ReturnType<typeof montar>>, trabajo: string) => w.find(`[data-trabajo="${trabajo}"]`)

describe('IasSection', () => {
  it('arriba lista tus IAs con su papel y su estado, antes de qué hace cada una', async () => {
    const e = estado()
    e.ias[3] = { ...e.ias[3], instalada: false }
    getIas.mockResolvedValue(e)
    const w = await montar()
    const tuyas = w.findAll('[data-tu-ia]')
    expect(tuyas.map((f) => f.attributes('data-tu-ia'))).toEqual(['claude', 'cursor', 'codex', 'gemini'])
    expect(tuyas[0].text()).toContain('Claude')
    expect(tuyas[0].text()).toContain('Principal')
    expect(tuyas[0].text()).toContain('Lista')
    expect(tuyas[1].text()).toContain('Ayudante')
    expect(tuyas[2].text()).toContain('Ayudante')
    expect(tuyas[3].text()).not.toContain('Ayudante')
    expect(tuyas[3].text()).toContain('No instalada')
    expect(w.text()).toContain('La principal por ahora es Claude')
    const primeraFila = w.find('[data-trabajo]').element
    expect(tuyas[3].element.compareDocumentPosition(primeraFila) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('muestra las cinco filas con su IA y su estado', async () => {
    const w = await montar()
    const filas = w.findAll('[data-trabajo]')
    expect(filas.map((f) => f.attributes('data-trabajo'))).toEqual(['obrera', 'revisor', 'reunion', 'mrs', 'memorias'])
    expect(filas[0].text()).toContain('Obrera de fondo (por defecto)')
    expect(filas[3].text()).toContain('Texto de MRs')
    expect((fila(w, 'obrera').find('select').element as HTMLSelectElement).value).toBe('cursor')
    expect(fila(w, 'mrs').text()).toContain('Lista')
  })

  it('apaga en el selector lo que no corresponde y dice por qué', async () => {
    const w = await montar()
    const gem = fila(w, 'obrera').find('option[value="gemini"]')
    expect(gem.attributes('disabled')).toBeDefined()
    expect(gem.text()).toContain('Sin aislamiento: no sirve para Obreras')
    expect(fila(w, 'mrs').find('option[value="cursor"]').exists()).toBe(false)
  })

  it('cambiar la IA de «Texto de MRs» a Codex guarda solo esa fila con el modelo vacío', async () => {
    const nuevo = estado()
    nuevo.trabajos.mrs = { ia: 'codex', modelo: '' }
    putIas.mockResolvedValue(nuevo)
    const w = await montar()
    await fila(w, 'mrs').find('select').setValue('codex')
    await flushPromises()
    expect(putIas).toHaveBeenCalledWith({ mrs: { ia: 'codex', modelo: '' } })
    expect((fila(w, 'mrs').find('select').element as HTMLSelectElement).value).toBe('codex')
    expect(fila(w, 'mrs').text()).toContain('Instalada')
  })

  it('el modelo se guarda al confirmarlo y sugiere los de esa IA', async () => {
    const nuevo = estado()
    nuevo.trabajos.revisor = { ia: 'claude', modelo: 'opus' }
    putIas.mockResolvedValue(nuevo)
    const w = await montar()
    const entrada = fila(w, 'revisor').find('input')
    const lista = document.getElementById(entrada.attributes('list')!)!
    expect([...lista.querySelectorAll('option')].map((o) => o.getAttribute('value'))).toEqual(['haiku', 'sonnet', 'opus'])
    await entrada.setValue('opus')
    await entrada.trigger('change')
    await flushPromises()
    expect(putIas).toHaveBeenCalledWith({ revisor: { ia: 'claude', modelo: 'opus' } })
    expect((fila(w, 'revisor').find('input').element as HTMLInputElement).value).toBe('opus')
  })

  it('con un 400 muestra el detalle y deja la IA anterior', async () => {
    putIas.mockRejectedValue(new ApiError(400, 'Codex no está instalada'))
    const w = await montar()
    await fila(w, 'mrs').find('select').setValue('codex')
    await flushPromises()
    expect(fila(w, 'mrs').find('[role="alert"]').text()).toBe('Codex no está instalada')
    expect((fila(w, 'mrs').find('select').element as HTMLSelectElement).value).toBe('claude')
  })

  it('si no puede leer el estado lo dice y deja reintentar', async () => {
    getIas.mockRejectedValueOnce(new ApiError(0, 'Se cortó la conexión'))
    const w = await montar()
    expect(w.find('[role="alert"]').text()).toContain('Se cortó la conexión')
    expect(w.find('[data-trabajo]').exists()).toBe(false)
    await w.find('button[data-reintentar]').trigger('click')
    await flushPromises()
    expect(w.findAll('[data-trabajo]')).toHaveLength(5)
  })

  it('con un guardado en vuelo se apagan los campos de todas las filas', async () => {
    let resolver!: (e: EstadoIas) => void
    putIas.mockReturnValueOnce(new Promise<EstadoIas>((r) => (resolver = r)))
    const w = await montar()
    await fila(w, 'mrs').find('select').setValue('codex')
    const campos = w.findAll('select, input')
    expect(campos).toHaveLength(13)
    expect(campos.every((c) => (c.element as HTMLInputElement).disabled)).toBe(true)
    const nuevo = estado()
    nuevo.trabajos.mrs = { ia: 'codex', modelo: '' }
    resolver(nuevo)
    await flushPromises()
    expect(w.findAll('select, input').some((c) => (c.element as HTMLInputElement).disabled)).toBe(false)
    expect(putIas).toHaveBeenCalledTimes(1)
  })

  it('con un 400 el modelo tipeado vuelve al guardado', async () => {
    putIas.mockRejectedValue(new ApiError(400, 'Modelo inválido'))
    const w = await montar()
    const entrada = fila(w, 'revisor').find('input')
    await entrada.setValue('xxx')
    await entrada.trigger('change')
    await flushPromises()
    expect((fila(w, 'revisor').find('input').element as HTMLInputElement).value).toBe('')
    expect(fila(w, 'revisor').find('[role="alert"]').text()).toBe('Modelo inválido')
  })

  it('cada fila es un grupo y cada control lleva el trabajo en su nombre', async () => {
    const w = await montar()
    const f = fila(w, 'mrs')
    expect(f.attributes('role')).toBe('group')
    const titulo = document.getElementById(f.attributes('aria-labelledby')!)!
    expect(titulo.textContent).toContain('Texto de MRs')
    expect(f.find('select').attributes('aria-label')).toBe('Texto de MRs · IA')
    expect(f.find('input').attributes('aria-label')).toBe('Texto de MRs · Modelo (opcional)')
    expect(f.attributes('aria-busy')).toBeUndefined()
    const desc = document.getElementById(f.find('select').attributes('aria-describedby')!)!
    expect(desc.textContent).toBe('Lista')
  })

  it('el error se asocia al control', async () => {
    putIas.mockRejectedValue(new ApiError(400, 'No'))
    const w = await montar()
    await fila(w, 'mrs').find('select').setValue('codex')
    await flushPromises()
    const err = fila(w, 'mrs').find('[role="alert"]')
    expect(fila(w, 'mrs').find('select').attributes('aria-describedby')).toContain(err.attributes('id'))
  })

  it('si el foco se perdió mientras guardaba, vuelve al control', async () => {
    let resolver!: (e: EstadoIas) => void
    putIas.mockReturnValueOnce(new Promise<EstadoIas>((r) => (resolver = r)))
    const w = await montar()
    const sel = fila(w, 'mrs').find('select').element as HTMLSelectElement
    sel.focus()
    await fila(w, 'mrs').find('select').setValue('codex')
    sel.blur()
    expect(document.activeElement).toBe(document.body)
    resolver(estado())
    await flushPromises()
    expect(document.activeElement).toBe(fila(w, 'mrs').find('select').element)
  })

  it('si Ando ya está en otro control, el foco se queda ahí', async () => {
    let resolver!: (e: EstadoIas) => void
    putIas.mockReturnValueOnce(new Promise<EstadoIas>((r) => (resolver = r)))
    const w = await montar()
    const otro = document.createElement('button')
    document.body.appendChild(otro)
    await fila(w, 'mrs').find('select').setValue('codex')
    otro.focus()
    resolver(estado())
    await flushPromises()
    expect(document.activeElement).toBe(otro)
    otro.remove()
  })

  it('aria-describedby no apunta al estado si no se muestra', async () => {
    const e = estado()
    e.ias = e.ias.filter((x) => x.id !== 'claude')
    getIas.mockResolvedValue(e)
    const w = await montar()
    expect(fila(w, 'mrs').find('[id="ias-s-mrs"]').exists()).toBe(false)
    expect(fila(w, 'mrs').find('select').attributes('aria-describedby')).toBeUndefined()
  })

  it('recargar limpia el error de una fila', async () => {
    putIas.mockRejectedValue(new ApiError(400, 'No'))
    const w = await montar()
    await fila(w, 'mrs').find('select').setValue('codex')
    await flushPromises()
    expect(fila(w, 'mrs').find('[role="alert"]').exists()).toBe(true)
    await (w.vm as unknown as { cargar: () => Promise<void> }).cargar()
    expect(fila(w, 'mrs').find('[role="alert"]').exists()).toBe(false)
  })

  describe('contexto', () => {
    const ctx = (w: Awaited<ReturnType<typeof montar>>, ia: string) => w.find(`[data-contexto="${ia}"]`)
    // El back de mentira: guarda lo que le mandan y lo devuelve en el estado.
    beforeEach(() => {
      const actual = estado()
      putContexto.mockImplementation(async (c: Record<string, Record<string, number | null>>) => {
        for (const [ia, v] of Object.entries(c)) Object.assign(actual.contexto[ia as 'claude'], v)
        return structuredClone(actual)
      })
    })
    const campo = (w: Awaited<ReturnType<typeof montar>>, ia: string, clave: string) => ctx(w, ia).find(`input[data-clave="${clave}"]`)

    it('hay una fila por IA instalada: Claude con dos campos, Codex con uno, el resto no se puede', async () => {
      const w = await montar()
      expect(w.findAll('[data-contexto]').map((f) => f.attributes('data-contexto'))).toEqual(['claude', 'cursor', 'codex', 'gemini'])
      expect(ctx(w, 'claude').findAll('input')).toHaveLength(2)
      expect(ctx(w, 'codex').findAll('input')).toHaveLength(1)
      expect(ctx(w, 'codex').text()).not.toContain('probar')
      for (const ia of ['cursor', 'gemini']) {
        expect(ctx(w, ia).findAll('input')).toHaveLength(0)
        expect(ctx(w, ia).text()).toContain('No se puede configurar desde Colmena')
      }
      expect(campo(w, 'claude', 'avisa').attributes('placeholder')).toBe('Lo que diga el programa')
    })

    it('una IA no instalada no tiene fila de contexto', async () => {
      const e = estado()
      e.ias[2].instalada = false
      getIas.mockResolvedValue(e)
      const w = await montar()
      expect(ctx(w, 'codex').exists()).toBe(false)
    })

    it('los campos son numéricos de 16 px y cada grupo se nombra con la IA', async () => {
      const w = await montar()
      const c = campo(w, 'claude', 'compacta')
      expect(c.attributes('inputmode')).toBe('numeric')
      expect(c.attributes('type')).toBe('text')
      expect(ctx(w, 'claude').attributes('role')).toBe('group')
      expect(document.getElementById(ctx(w, 'claude').attributes('aria-labelledby')!)!.textContent).toBe('Contexto de Claude')
      expect(c.attributes('aria-label')).toContain('Claude')
    })

    it('un umbral fuera de rango se marca al tipear y no se guarda', async () => {
      const w = await montar()
      const c = campo(w, 'claude', 'compacta')
      await c.setValue('95')
      expect(ctx(w, 'claude').find('[role="alert"]').text()).toBe('El umbral va de 10 a 90')
      expect(c.attributes('aria-invalid')).toBe('true')
      expect(document.getElementById(c.attributes('aria-describedby')!)).not.toBeNull()
      await c.trigger('change')
      await flushPromises()
      expect(putContexto).not.toHaveBeenCalled()
      await c.setValue('abc')
      expect(ctx(w, 'claude').find('[role="alert"]').exists()).toBe(true)
      await c.setValue('60')
      expect(ctx(w, 'claude').find('[role="alert"]').exists()).toBe(false)
      expect(c.attributes('aria-describedby')).toBeUndefined()
    })

    it('mientras se tipea «6» camino a «60» no hay alerta ni aria-invalid; al salir del campo sí', async () => {
      const w = await montar()
      const c = campo(w, 'claude', 'compacta')
      ;(c.element as HTMLInputElement).value = '6'
      await c.trigger('input')
      expect(ctx(w, 'claude').find('[role="alert"]').exists()).toBe(false)
      expect(c.attributes('aria-invalid')).toBeUndefined()
      ;(c.element as HTMLInputElement).value = '60'
      await c.trigger('input')
      expect(ctx(w, 'claude').find('[role="alert"]').exists()).toBe(false)
      ;(c.element as HTMLInputElement).value = '6'
      await c.trigger('input')
      await c.trigger('blur')
      expect(ctx(w, 'claude').find('[role="alert"]').text()).toBe('El umbral va de 10 a 90')
      expect(c.attributes('aria-invalid')).toBe('true')
      ;(c.element as HTMLInputElement).value = '60'
      await c.trigger('input')
      expect(ctx(w, 'claude').find('[role="alert"]').exists()).toBe(false)
      expect(putContexto).not.toHaveBeenCalled()
    })

    it('la región aria-live del orden queda montada y vacía antes del error, así los lectores lo anuncian', async () => {
      const w = await montar()
      const vivo = ctx(w, 'claude').find('[aria-live="polite"]')
      expect(vivo.exists()).toBe(true)
      expect(vivo.text()).toBe('')
      expect(vivo.classes()).toContain('sr-only')
      expect(campo(w, 'claude', 'avisa').attributes('aria-describedby')).toBeUndefined()
      for (const [clave, v] of [['compacta', '50'], ['avisa', '60']] as const) {
        const el = campo(w, 'claude', clave)
        ;(el.element as HTMLInputElement).value = v
        await el.trigger('input')
      }
      const mismo = ctx(w, 'claude').find('[aria-live="polite"]')
      expect(mismo.element).toBe(vivo.element)
      expect(mismo.text()).toBe('«Avisa al» tiene que ser menor que «compacta al»')
      expect(mismo.classes()).not.toContain('sr-only')
    })

    it('el orden avisa < compacta sí se marca en vivo, con aria-live polite y sin role alert', async () => {
      const w = await montar()
      for (const [clave, v] of [['compacta', '50'], ['avisa', '60']] as const) {
        const el = campo(w, 'claude', clave)
        ;(el.element as HTMLInputElement).value = v
        await el.trigger('input')
      }
      const p = ctx(w, 'claude').find('p.error')
      expect(p.text()).toBe('«Avisa al» tiene que ser menor que «compacta al»')
      expect(p.attributes('aria-live')).toBe('polite')
      expect(p.attributes('role')).toBeUndefined()
      expect(putContexto).not.toHaveBeenCalled()
    })

    it('«avisa» tiene que ser menor que «compacta»', async () => {
      const w = await montar()
      await campo(w, 'claude', 'compacta').setValue('50')
      await flushPromises()
      expect(putContexto).toHaveBeenCalledTimes(1)
      await campo(w, 'claude', 'avisa').setValue('50')
      expect(ctx(w, 'claude').find('[role="alert"]').text()).toBe('«Avisa al» tiene que ser menor que «compacta al»')
      await campo(w, 'claude', 'avisa').trigger('change')
      await flushPromises()
      expect(putContexto).toHaveBeenCalledTimes(1)
    })

    it('al confirmar un valor válido guarda los dos umbrales de esa IA y vacío es null', async () => {
      const w = await montar()
      await campo(w, 'claude', 'compacta').setValue('60')
      await campo(w, 'claude', 'compacta').trigger('change')
      await flushPromises()
      expect(putContexto).toHaveBeenCalledWith({ claude: { avisa: null, compacta: 60 } })
      expect(putIas).not.toHaveBeenCalled()
      await campo(w, 'claude', 'avisa').setValue('40')
      await campo(w, 'claude', 'avisa').trigger('change')
      await flushPromises()
      expect(putContexto).toHaveBeenLastCalledWith({ claude: { avisa: 40, compacta: 60 } })
      expect((campo(w, 'claude', 'avisa').element as HTMLInputElement).value).toBe('40')
      await campo(w, 'claude', 'avisa').setValue('')
      await campo(w, 'claude', 'avisa').trigger('change')
      await flushPromises()
      expect(putContexto).toHaveBeenLastCalledWith({ claude: { avisa: null, compacta: 60 } })
    })

    it('Codex guarda solo «compacta al»', async () => {
      const w = await montar()
      await campo(w, 'codex', 'compacta').setValue('50')
      await campo(w, 'codex', 'compacta').trigger('change')
      await flushPromises()
      expect(putContexto).toHaveBeenCalledWith({ codex: { compacta: 50 } })
    })

    it('con un 400 del back muestra el detalle y el campo vuelve a lo guardado', async () => {
      putContexto.mockRejectedValueOnce(new ApiError(400, 'Codex no deja configurar el contexto desde Colmena'))
      const w = await montar()
      const c = campo(w, 'claude', 'compacta')
      await c.setValue('60')
      await c.trigger('change')
      await flushPromises()
      expect(ctx(w, 'claude').find('[role="alert"]').text()).toBe('Codex no deja configurar el contexto desde Colmena')
      expect((c.element as HTMLInputElement).value).toBe('')
    })

    it('durante el guardado se apagan los campos y después el foco vuelve si se perdió', async () => {
      let resolver!: (e: EstadoIas) => void
      putContexto.mockReturnValueOnce(new Promise<EstadoIas>((r) => (resolver = r)))
      const w = await montar()
      const c = campo(w, 'claude', 'compacta')
      ;(c.element as HTMLInputElement).focus()
      await c.setValue('60')
      await c.trigger('change')
      expect(w.findAll('select, input').every((x) => (x.element as HTMLInputElement).disabled)).toBe(true)
      resolver(estado())
      await flushPromises()
      expect(document.activeElement).toBe(c.element)
    })
  })
})
