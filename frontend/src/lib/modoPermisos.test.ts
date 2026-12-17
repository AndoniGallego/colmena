import { describe, expect, it } from 'vitest'
import type { Agent } from '../api/types'
import { NIVELES, ayudaNivel, etiquetaChipModo, etiquetaModo, etiquetaNivel, motivoNoCambiar, nivelDe, puedeCambiarNivel } from './modoPermisos'

const agente = (extra: Partial<Agent> = {}): Agent => ({
  pane_id: 'g1:p1', kind: 'claude', status: 'idle', session_id: 's1', title: 'S', doing: '', pending: '',
  asks_user: false, last_activity: null, ...extra,
})

describe('niveles', () => {
  it('son tres, de menos a más libertad', () => {
    expect([...NIVELES]).toEqual(['default', 'acceptEdits', 'auto'])
  })

  it.each([['default', 'default'], ['acceptEdits', 'acceptEdits'], ['auto', 'auto'], ['plan', null], ['dontAsk', null], ['raro', null], [undefined, null]])(
    'nivelDe(%s) = %s',
    (modo, esperado) => expect(nivelDe(modo)).toBe(esperado),
  )

  it('etiquetas y ayudas de los tres', () => {
    expect(NIVELES.map(etiquetaNivel)).toEqual(['Supervisada', 'Acepta ediciones', 'Automática'])
    for (const n of NIVELES) expect(ayudaNivel(n).length).toBeGreaterThan(10)
  })

  it('etiquetaModo cubre auto y los modos sueltos', () => {
    expect(etiquetaModo('auto')).toBe('Automática')
    expect(etiquetaModo('plan')).toBe('Plan')
    expect(etiquetaModo('dontAsk')).toBe('Sin preguntas')
    expect(etiquetaModo('raro')).toBeNull()
    expect(etiquetaModo(undefined)).toBeNull()
  })
})

describe('puedeCambiarNivel', () => {
  it('sí en una sesión claude de terminal propia con sesión', () => {
    expect(puedeCambiarNivel(agente())).toBe(true)
  })
  it.each([
    ['terminal ajena', { pane_id: 'w1:p1' }],
    ['no es claude', { kind: 'shell' as const }],
    ['sin sesión', { session_id: null }],
  ])('no con %s', (_n, extra) => {
    expect(puedeCambiarNivel(agente(extra as Partial<Agent>))).toBe(false)
  })

  it('motivo si trabaja o espera una respuesta', () => {
    expect(motivoNoCambiar(agente())).toBeNull()
    expect(motivoNoCambiar(agente({ status: 'working' }))).toBe('Esperá a que termine')
    expect(motivoNoCambiar(agente({ status: 'blocked' }))).toBe('Respondé el pedido pendiente primero')
  })

  it('solo deja cambiar con la sesión quieta, como el back (idle o done)', () => {
    expect(motivoNoCambiar(agente({ status: 'done' }))).toBeNull()
    expect(motivoNoCambiar(agente({ status: 'unknown' as Agent['status'] }))).toBe('Esperá a que termine')
  })
})

describe('etiquetaChipModo: la píldora solo cuando el nivel no es el de arranque', () => {
  it('Automática no lleva píldora', () => {
    expect(etiquetaChipModo('auto')).toBeNull()
  })
  it('los otros niveles y los modos sueltos sí', () => {
    expect(etiquetaChipModo('default')).toBe('Supervisada')
    expect(etiquetaChipModo('acceptEdits')).toBe('Acepta ediciones')
    expect(etiquetaChipModo('plan')).toBe('Plan')
    expect(etiquetaChipModo(undefined)).toBeNull()
  })
})
