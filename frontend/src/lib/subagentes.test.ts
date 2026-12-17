import { describe, expect, it } from 'vitest'
import type { Subagente } from '../api/types'
import { normalizeSubagentes } from '../api/normalize'
import { anyWorking, latest, stepOf } from './subagentes'

const mk = (id: string, estado: Subagente['estado']): Subagente => ({ id, descripcion: id, tipo: '', modelo: '', estado, inicio: '', segundos: 0, paso: '', tokens: null })

describe('subagentes', () => {
  it('elige el agente más reciente que trabaja', () => {
    const a = { ...mk('a', 'trabajando'), segundos: 90, paso: 'Leyendo' }
    const b = { ...mk('b', 'trabajando'), segundos: 12, paso: 'Corriendo pruebas' }
    const c = { ...mk('c', 'termino'), segundos: 1 }
    expect(latest([a, b, c])?.id).toBe('b')
    expect(latest([c, mk('d', 'termino')])?.id).toBe('c')
    expect(latest([])).toBeNull()
    expect(stepOf(b)).toBe('Corriendo pruebas')
    expect(stepOf(mk('x', 'sin_actividad'))).toBe('Sin actividad hace un rato')
  })
  it('sabe si alguno trabaja', () => {
    const l = Array.from({ length: 8 }, (_, i) => mk(String(i), 'termino'))
    expect(anyWorking(l)).toBe(false)
    expect(anyWorking([...l, mk('t', 'trabajando')])).toBe(true)
  })
  it('normaliza datos raros', () => {
    const out = normalizeSubagentes({ items: [{ id: 'x', estado: 'rarisimo', segundos: -3, tokens: null }, { nada: 1 }, null] })
    expect(out).toEqual([{ id: 'x', descripcion: 'Subagente', tipo: '', modelo: '', estado: 'sin_actividad', inicio: '', segundos: 0, paso: '', tokens: null }])
    expect(normalizeSubagentes(null)).toEqual([])
  })
})
