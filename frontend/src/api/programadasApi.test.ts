import { describe, expect, it } from 'vitest'
import { normalizarProgramadas, normalizarPrograma } from './programadasApi'

const ID = 'a'.repeat(32)

describe('programadasApi', () => {
  it('trae la disponibilidad por Obrera; un backend viejo solo con cursor_disponible la deduce', () => {
    expect(normalizarProgramadas({ obreras_disponibles: { cursor: true, codex: false, x: 'si' }, cursor_disponible: true }).obreras_disponibles).toEqual({ cursor: true, codex: false })
    expect(normalizarProgramadas({ cursor_disponible: true }).obreras_disponibles).toEqual({ cursor: true })
  })

  it('acepta los seis agentes y vuelve a claude con uno raro', () => {
    for (const a of ['claude', 'cursor', 'codex', 'gemini', 'claude_fondo', 'fondo']) expect(normalizarPrograma({ id: ID, agente: a })?.agente).toBe(a)
    expect(normalizarPrograma({ id: ID, agente: 'otro' })?.agente).toBe('claude')
  })
})
