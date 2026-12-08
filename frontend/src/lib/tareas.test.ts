import { describe, expect, it } from 'vitest'
import { MAX_PEDIDO, agenteDeForm, armarCuerpoPrograma, cuandoTexto, estadoCorrida, etiquetaAgente, formDesdeAgente, proximaTexto, validarPrograma, type Agente, type FormPrograma } from './tareas'

const base: FormPrograma = { nombre: 'Revisar MRs', repo: '/r/a', pedido: 'Mirá los MRs abiertos', modo: 'pestana', fondoIa: '', modelo: '', tipo: 'diaria', hora: '09:00', dias: [], dia: 1 }

describe('lib/tareas', () => {
  it('cuandoTexto cubre diaria, días y semanal', () => {
    expect(cuandoTexto({ tipo: 'diaria', hora: '09:00' })).toBe('Todos los días a las 09:00')
    expect(cuandoTexto({ tipo: 'dias', hora: '08:30', dias: [4, 0, 2] })).toBe('Lun, Mié y Vie a las 08:30')
    expect(cuandoTexto({ tipo: 'dias', hora: '08:30', dias: [0] })).toBe('Lun a las 08:30')
    expect(cuandoTexto({ tipo: 'semanal', hora: '18:00', dia: 4 })).toBe('Los viernes a las 18:00')
  })

  it('proximaTexto: pausada, sin fecha y hoy/mañana', () => {
    const ahora = new Date(2026, 10, 17, 10, 0).getTime() / 1000
    expect(proximaTexto(null, ahora)).toBe('Pausada')
    expect(proximaTexto(new Date(2026, 10, 17, 18, 30).getTime() / 1000, ahora)).toBe('Hoy 18:30')
    expect(proximaTexto(new Date(2026, 10, 18, 9, 5).getTime() / 1000, ahora)).toBe('Mañana 09:05')
    expect(proximaTexto(new Date(2026, 10, 20, 9, 5).getTime() / 1000, ahora)).toMatch(/^Vie 20\/11 09:05$/)
  })

  it('validarPrograma pide lo mínimo y devuelve un mensaje claro', () => {
    expect(validarPrograma(base, {})).toBe('')
    expect(validarPrograma({ ...base, nombre: '  ' }, {})).toMatch(/nombre/i)
    expect(validarPrograma({ ...base, repo: '' }, {})).toMatch(/repo/i)
    expect(validarPrograma({ ...base, pedido: '' }, {})).toMatch(/pedido/i)
    expect(validarPrograma({ ...base, pedido: 'x'.repeat(MAX_PEDIDO + 1) }, {})).toMatch(/3800/)
    expect(MAX_PEDIDO).toBe(3800)
    expect(validarPrograma({ ...base, pedido: 'x'.repeat(MAX_PEDIDO) }, {})).toBe('')
    expect(validarPrograma({ ...base, hora: '25:00' }, {})).toMatch(/hora/i)
    expect(validarPrograma({ ...base, tipo: 'dias', dias: [] }, {})).toMatch(/día/i)
    expect(validarPrograma({ ...base, modo: 'fondo', fondoIa: 'cursor' }, { cursor: false })).toMatch(/Cursor/)
    expect(validarPrograma({ ...base, modo: 'fondo', fondoIa: 'cursor', modelo: 'a b' }, { cursor: true })).toMatch(/modelo/i)
  })

  it('armarCuerpoPrograma manda solo lo que corresponde al tipo y al agente', () => {
    expect(armarCuerpoPrograma(base)).toEqual({ nombre: 'Revisar MRs', repo: '/r/a', pedido: 'Mirá los MRs abiertos', agente: 'claude', modelo: '', cuando: { tipo: 'diaria', hora: '09:00' } })
    expect(armarCuerpoPrograma({ ...base, tipo: 'dias', dias: [4, 0] }).cuando).toEqual({ tipo: 'dias', hora: '09:00', dias: [0, 4] })
    expect(armarCuerpoPrograma({ ...base, tipo: 'semanal', dia: 3 }).cuando).toEqual({ tipo: 'semanal', hora: '09:00', dia: 3 })
    expect(armarCuerpoPrograma({ ...base, modelo: 'gpt-5' }).modelo).toBe('')
    expect(armarCuerpoPrograma({ ...base, modo: 'fondo', fondoIa: 'codex', modelo: ' gpt-5 ' })).toMatchObject({ agente: 'codex', modelo: 'gpt-5' })
  })

  it('agente y formulario son inversos y el cursor viejo sigue', () => {
    expect(formDesdeAgente('cursor')).toEqual({ modo: 'fondo', fondoIa: 'cursor' })
    expect(formDesdeAgente('fondo')).toEqual({ modo: 'fondo', fondoIa: '' })
    expect(formDesdeAgente('claude')).toEqual({ modo: 'pestana', fondoIa: '' })
    expect(formDesdeAgente('claude_fondo')).toEqual({ modo: 'fondo', fondoIa: 'claude' })
    for (const a of ['claude', 'cursor', 'codex', 'gemini', 'claude_fondo', 'fondo'] as Agente[]) expect(agenteDeForm({ ...base, ...formDesdeAgente(a) })).toBe(a)
  })

  it('validarPrograma frena una IA de fondo no disponible, pero no la de Ajustes', () => {
    expect(validarPrograma({ ...base, modo: 'fondo', fondoIa: 'codex' }, { codex: false })).toMatch(/Codex/)
    expect(validarPrograma({ ...base, modo: 'fondo', fondoIa: '' }, {})).toBe('')
    expect(validarPrograma({ ...base, modo: 'pestana', fondoIa: 'codex' }, { codex: false })).toBe('')
  })

  it('etiquetaAgente nombra la IA de cada tarea', () => {
    expect(etiquetaAgente('claude')).toBe('Obrera Claude (pestaña)')
    expect(etiquetaAgente('codex')).toBe('Obrera Codex')
    expect(etiquetaAgente('claude_fondo')).toBe('Obrera Claude (de fondo)')
    expect(etiquetaAgente('fondo')).toBe('De fondo (la de Ajustes)')
  })

  it('con la IA de Ajustes no se manda modelo (se usa el de Ajustes), ni se valida', () => {
    const f: FormPrograma = { ...base, modo: 'fondo', fondoIa: '', modelo: 'composer-2.5-fast' }
    expect(armarCuerpoPrograma(f)).toMatchObject({ agente: 'fondo', modelo: '' })
    expect(validarPrograma({ ...f, modelo: 'a b' }, {})).toBe('')
  })

  it('estadoCorrida mapea cada estado a icono y etiqueta', () => {
    expect(estadoCorrida('ok').icono).toBe('check')
    expect(estadoCorrida('fallo').icono).toBe('warn')
    expect(estadoCorrida('salteada').icono).toBe('minus')
    expect(estadoCorrida('en_curso').icono).toBe('clock')
    expect(estadoCorrida('raro').etiqueta).toBe('raro')
  })
})
