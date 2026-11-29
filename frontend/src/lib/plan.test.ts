import { describe, expect, it } from 'vitest'
import { avance, claveDePlan, etiquetaAvance, versionesDePlan, PLAN_LIMITES, vigentesDePlan, toPlan } from './plan'

const plan = (id: string, estados: string[], titulo = 'T') => ({
  id,
  titulo,
  pasos: estados.map((estado, i) => ({ texto: `paso ${i + 1}`, estado })),
})
const msg = (...bloques: unknown[]) => bloques.map((b) => '```plan\n' + JSON.stringify(b) + '\n```').join('\n')

describe('toPlan', () => {
  it('lee id, título y pasos con su estado', () => {
    const p = toPlan(plan('a', ['hecho', 'en_curso', 'pendiente']))!
    expect(p.id).toBe('a')
    expect(p.pasos.map((s) => s.estado)).toEqual(['hecho', 'en_curso', 'pendiente'])
  })
  it('un estado raro pasa a pendiente; acepta sin guion bajo', () => {
    const p = toPlan({ id: 'a', pasos: [{ texto: 'x', estado: 'quién sabe' }, { texto: 'y', estado: 'en curso' }, { texto: 'z' }] })!
    expect(p.pasos.map((s) => s.estado)).toEqual(['pendiente', 'en_curso', 'pendiente'])
  })
  it('sin pasos con texto no es plan', () => {
    expect(toPlan({ id: 'a', pasos: [{ texto: ' ' }] })).toBeNull()
    expect(toPlan({ id: 'a' })).toBeNull()
    expect(toPlan(null)).toBeNull()
  })
  it('sin id usa el título', () => {
    expect(toPlan({ titulo: 'Mi plan', pasos: [{ texto: 'x' }] })!.id).toBe('mi-plan')
  })
  it('topes de pasos y de largo', () => {
    const p = toPlan({ id: 'a', pasos: Array.from({ length: 20 }, () => ({ texto: 'x'.repeat(300) })) })!
    expect(p.pasos).toHaveLength(PLAN_LIMITES.pasos)
    expect(p.pasos[0].texto.length).toBeLessThanOrEqual(PLAN_LIMITES.texto)
  })
})

describe('avance', () => {
  it('cuenta hechos, omitidos como resueltos y marca el actual', () => {
    const a = avance(toPlan(plan('a', ['hecho', 'omitido', 'en_curso', 'pendiente']))!)
    expect(a).toEqual({ hechos: 2, total: 4, actual: 2, falla: false, completo: false })
  })
  it('sin en_curso el actual es el primer pendiente', () => {
    expect(avance(toPlan(plan('a', ['hecho', 'pendiente', 'pendiente']))!).actual).toBe(1)
  })
  it('completo y con falla', () => {
    expect(avance(toPlan(plan('a', ['hecho', 'hecho']))!)).toMatchObject({ completo: true, actual: -1 })
    expect(avance(toPlan(plan('a', ['hecho', 'falla']))!).falla).toBe(true)
  })
  it('etiqueta', () => {
    expect(etiquetaAvance(avance(toPlan(plan('a', ['hecho', 'en_curso', 'pendiente']))!))).toBe('1/3')
  })
})

describe('vigentesDePlan', () => {
  it('el último por id gana, en orden de aparición', () => {
    const msgs = [
      { id: 'm1', assistant: true, text: msg(plan('a', ['en_curso', 'pendiente']), plan('b', ['pendiente'])) },
      { id: 'm2', assistant: false, text: 'ok' },
      { id: 'm3', assistant: true, text: msg(plan('a', ['hecho', 'en_curso'])) },
    ]
    const v = vigentesDePlan(msgs)
    expect(v.map((p) => p.id)).toEqual(['a', 'b'])
    expect(v[0].pasos[0].estado).toBe('hecho')
  })
  it('ignora mensajes del usuario con bloques citados', () => {
    expect(vigentesDePlan([{ id: 'u', assistant: false, text: msg(plan('a', ['hecho'])) }])).toEqual([])
  })
  it('un plan completo deja de ser vigente', () => {
    const v = vigentesDePlan([{ id: 'm', assistant: true, text: msg(plan('a', ['hecho', 'hecho'])) }])
    expect(v).toEqual([])
  })
})

describe('versionesDePlan', () => {
  it('guarda el último de cada id, también los terminados, para plegar los viejos', () => {
    const msgs = [
      { id: 'm1', assistant: true, text: msg(plan('a', ['en_curso'])) },
      { id: 'm2', assistant: true, text: msg(plan('a', ['hecho'])) },
    ]
    const u = versionesDePlan(msgs)
    expect(u.get('a')).toBe(claveDePlan(toPlan(plan('a', ['hecho']))!))
    expect(u.get('a')).not.toBe(claveDePlan(toPlan(plan('a', ['en_curso']))!))
  })
})
