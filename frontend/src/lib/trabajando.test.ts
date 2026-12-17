import { afterEach, describe, expect, it } from 'vitest'
import { cambiarPreferencia } from '../i18n'
import type { IndexedItem } from './transcript'
import { herramientaEnCurso, inicioDelTurno, relojTrabajo, trabajoTerminado } from './trabajando'

afterEach(() => cambiarPreferencia('es'))

const item = (o: Partial<IndexedItem>): IndexedItem => ({ kind: 'claude', text: '', name: '', summary: '', ts: '', idx: 0, ...o })

describe('relojTrabajo', () => {
  it('minutos y segundos con dos cifras, horas solo si hacen falta', () => {
    expect(relojTrabajo(0)).toBe('0:00')
    expect(relojTrabajo(9_400)).toBe('0:09')
    expect(relojTrabajo(102_000)).toBe('1:42')
    expect(relojTrabajo(3_725_000)).toBe('1:02:05')
  })
  it('un reloj del servidor adelantado no da negativo', () => {
    expect(relojTrabajo(-5_000)).toBe('0:00')
  })
})

describe('trabajoTerminado', () => {
  it('en castellano', () => {
    expect(trabajoTerminado(14_000)).toBe('Trabajó 14 s')
    expect(trabajoTerminado(134_000)).toBe('Trabajó 2 m 14 s')
    expect(trabajoTerminado(120_000)).toBe('Trabajó 2 m')
    expect(trabajoTerminado(3_900_000)).toBe('Trabajó 1 h 5 m')
  })
  it('en inglés', () => {
    cambiarPreferencia('en')
    expect(trabajoTerminado(134_000)).toBe('Worked 2m 14s')
    expect(trabajoTerminado(3_900_000)).toBe('Worked 1h 5m')
  })
})

describe('herramientaEnCurso', () => {
  it('la del último ítem si es una herramienta, con su verbo y destino', () => {
    const items = [item({ kind: 'user', idx: 1 }), item({ kind: 'tool', name: 'Bash', summary: 'npm test', idx: 2 })]
    expect(herramientaEnCurso(items)).toBe('Corrió npm test')
  })
  it('nada si lo último es texto de Claude o no hay ítems', () => {
    expect(herramientaEnCurso([item({ kind: 'tool', name: 'Read', summary: 'a.ts', idx: 1 }), item({ kind: 'claude', idx: 2 })])).toBe('')
    expect(herramientaEnCurso([])).toBe('')
  })
})

describe('inicioDelTurno', () => {
  it('el ts del último mensaje de Ando', () => {
    const items = [
      item({ kind: 'user', ts: '2026-12-12T10:00:00Z', idx: 1 }),
      item({ kind: 'claude', ts: '2026-12-12T10:00:05Z', idx: 2 }),
      item({ kind: 'user', ts: '2026-12-12T10:05:00Z', idx: 3 }),
      item({ kind: 'tool', ts: '2026-12-12T10:05:09Z', idx: 4 }),
    ]
    expect(inicioDelTurno(items)).toBe(Date.parse('2026-12-12T10:05:00Z'))
  })
  it('manda el inicio de turno del servidor: también cuenta un mensaje automático (aviso, despertador)', () => {
    const items = [item({ kind: 'user', ts: '2026-12-12T08:00:00Z', idx: 1 }), item({ kind: 'tool', ts: '2026-12-12T10:05:09Z', idx: 2 })]
    expect(inicioDelTurno(items, '2026-12-12T10:05:00Z')).toBe(Date.parse('2026-12-12T10:05:00Z'))
    expect(inicioDelTurno(items, '')).toBe(Date.parse('2026-12-12T08:00:00Z'))
    expect(inicioDelTurno(items, 'basura')).toBe(Date.parse('2026-12-12T08:00:00Z'))
  })
  it('manda el más nuevo entre el servidor, el último mensaje de Ando y el recién enviado', () => {
    const items = [item({ kind: 'user', ts: '2026-12-12T10:05:00Z', idx: 1 })]
    expect(inicioDelTurno(items, '2026-12-12T09:00:00Z')).toBe(Date.parse('2026-12-12T10:05:00Z'))
    expect(inicioDelTurno(items, '2026-12-12T09:00:00Z', '2026-12-12T10:07:00Z')).toBe(Date.parse('2026-12-12T10:07:00Z'))
    expect(inicioDelTurno([], '', '2026-12-12T10:07:00Z')).toBe(Date.parse('2026-12-12T10:07:00Z'))
  })
  it('si retomó tras un permiso o una respuesta, cuenta desde ahí y no desde la espera', () => {
    const items = [item({ kind: 'user', ts: '2026-12-12T08:00:00Z', idx: 1 })]
    const retomo = Date.parse('2026-12-12T10:40:00Z')
    expect(inicioDelTurno(items, '', '', retomo)).toBe(retomo)
    expect(inicioDelTurno(items, '', '', Date.parse('2026-12-12T07:00:00Z'))).toBe(Date.parse('2026-12-12T08:00:00Z'))
    expect(inicioDelTurno(items, '', '', null)).toBe(Date.parse('2026-12-12T08:00:00Z'))
  })
  it('null si no hay mensaje de Ando o su ts no se entiende', () => {
    expect(inicioDelTurno([item({ kind: 'claude', ts: '2026-12-12T10:00:00Z' })])).toBeNull()
    expect(inicioDelTurno([item({ kind: 'user', ts: '' })])).toBeNull()
  })
})
