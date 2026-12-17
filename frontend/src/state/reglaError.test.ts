import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PropuestaRegla, ReglaErrorApi } from '../api/reglaErrorApi'
import { aprobarRegla, cerrarReglaError, edicionValida, proponerRegla, rz, setReglaErrorApi } from './reglaError'

const prop = (x: Partial<PropuestaRegla> = {}): PropuestaRegla => ({
  id: 'a'.repeat(32), tipo: 'regla', titulo: 'No borrar', texto: 'Nunca borres.', patron: '', mensaje: '', destino: 'kit', tiene_repo: true, ...x,
})
const pedido = { origen: 'problema', sesion_id: 'w1:p1', nombre: 'Back', tipo: 'otro', detalle: 'x' } as const

function api(over: Partial<ReglaErrorApi> = {}): ReglaErrorApi {
  return { proponer: vi.fn().mockResolvedValue(prop()), aprobar: vi.fn().mockResolvedValue('/kit/reglas/trabajo/no-borrar.md'), rechazar: vi.fn().mockResolvedValue(undefined), ...over }
}

beforeEach(() => void cerrarReglaError())

describe('edicionValida', () => {
  const e = { destino: 'kit' as const, titulo: 't', texto: 'a\nb\nc', patron: '', mensaje: '' }
  it('acepta hasta 3 líneas y rechaza vacías, largas o sin título', () => {
    expect(edicionValida('regla', e)).toBe(true)
    expect(edicionValida('regla', { ...e, texto: 'a\nb\nc\nd' })).toBe(false)
    expect(edicionValida('regla', { ...e, texto: ' \n ' })).toBe(false)
    expect(edicionValida('regla', { ...e, titulo: ' ' })).toBe(false)
  })
  it('el gancho pide patrón y solo va al kit', () => {
    expect(edicionValida('gancho', { ...e, patron: 'rm -rf' })).toBe(true)
    expect(edicionValida('gancho', e)).toBe(false)
    expect(edicionValida('gancho', { ...e, patron: 'x', destino: 'repo' })).toBe(false)
  })
})

describe('flujo', () => {
  it('propone, deja editar y recién al aprobar guarda con lo editado', async () => {
    const a = api()
    setReglaErrorApi(a)
    await proponerRegla(pedido)
    expect(rz.open && rz.propuesta?.id).toBe('a'.repeat(32))
    expect(a.aprobar).not.toHaveBeenCalled()
    rz.edicion.texto = 'Nunca borres el repo.'
    await aprobarRegla()
    expect(a.aprobar).toHaveBeenCalledWith('a'.repeat(32), expect.objectContaining({ texto: 'Nunca borres el repo.', destino: 'kit' }))
    expect(rz.guardado).toBe('/kit/reglas/trabajo/no-borrar.md')
  })

  it('no aprueba una regla inválida', async () => {
    const a = api()
    setReglaErrorApi(a)
    await proponerRegla(pedido)
    rz.edicion.texto = '1\n2\n3\n4'
    await aprobarRegla()
    expect(a.aprobar).not.toHaveBeenCalled()
  })

  it('descartar avisa al servidor y no guarda', async () => {
    const a = api()
    setReglaErrorApi(a)
    await proponerRegla(pedido)
    await cerrarReglaError(true)
    expect(a.rechazar).toHaveBeenCalledWith('a'.repeat(32))
    expect(a.aprobar).not.toHaveBeenCalled()
    expect(rz.open).toBe(false)
  })

  it('si Claude no arma la propuesta muestra el error y no hay nada para aprobar', async () => {
    setReglaErrorApi(api({ proponer: vi.fn().mockRejectedValue(new Error('Claude no pudo')) }))
    await proponerRegla(pedido)
    expect(rz.propuesta).toBeNull()
    expect(rz.error).not.toBe('')
    await aprobarRegla()
    expect(rz.guardado).toBe('')
  })
})
