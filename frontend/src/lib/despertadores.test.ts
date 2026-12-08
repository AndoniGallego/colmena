import { describe, expect, it } from 'vitest'
import { chips, disparoDe, estadoDespertador, relojDe, vivo } from './despertadores'
import type { Despertador } from '../api/despertadoresApi'

const d = (p: Partial<Despertador>): Despertador => ({
  id: 'a'.repeat(32), texto: 'Retomá', estado: 'pendiente', disparo: { tipo: 'en', minutos: 15 }, cuando_texto: '15:30',
  vence: 1700000000, destino: { pane_id: 'w1:p1', nombre: 'Backend' }, origen: 'ando', creado: 1, ...p,
})

describe('chips del despertador', () => {
  it('ofrece 15 min · 30 min · 1 h · 2 h · Hora… · Cuando termine…', () => {
    expect(chips().map((c) => c.label)).toEqual(['15 min', '30 min', '1 h', '2 h', 'Hora…', 'Cuando termine…'])
  })

  it('cada chip de tiempo arma un disparo «en» con sus minutos', () => {
    expect(disparoDe({ chip: '15' })).toEqual({ tipo: 'en', minutos: 15 })
    expect(disparoDe({ chip: '60' })).toEqual({ tipo: 'en', minutos: 60 })
    expect(disparoDe({ chip: '120' })).toEqual({ tipo: 'en', minutos: 120 })
  })

  it('«Hora…» necesita una hora HH:MM válida', () => {
    expect(disparoDe({ chip: 'hora', hora: '09:05' })).toEqual({ tipo: 'hora', hora: '09:05' })
    expect(disparoDe({ chip: 'hora', hora: '' })).toBeNull()
    expect(disparoDe({ chip: 'hora', hora: '25:00' })).toBeNull()
  })

  it('«Cuando termine…» va a una sesión o a un MR', () => {
    expect(disparoDe({ chip: 'fin', fin: { tipo: 'sesion', id: 'w2:p1', nombre: 'Front' } }))
      .toEqual({ tipo: 'sesion_termina', sesion: 'w2:p1', nombre: 'Front' })
    expect(disparoDe({ chip: 'fin', fin: { tipo: 'mr', id: '7:12', nombre: '!12' } })).toEqual({ tipo: 'pipeline_termina', mr: '7:12' })
    expect(disparoDe({ chip: 'fin' })).toBeNull()
    expect(disparoDe({ chip: null })).toBeNull()
  })
})

describe('estados y relojito', () => {
  it('solo pendiente y por entregar siguen vivos', () => {
    expect(vivo(d({}))).toBe(true)
    expect(vivo(d({ estado: 'por_entregar' }))).toBe(true)
    expect(vivo(d({ estado: 'entregado' }))).toBe(false)
    expect(vivo(d({ estado: 'cancelado' }))).toBe(false)
  })

  it('nombra cada estado en palabras', () => {
    expect(estadoDespertador('pendiente')).toBe('Pendiente')
    expect(estadoDespertador('por_entregar')).toBe('Por entregar')
    expect(estadoDespertador('salteado')).toBe('Salteado')
    expect(estadoDespertador('fallido')).toBe('Falló')
    expect(estadoDespertador('incierto')).toBe('Puede que haya llegado')
    expect(estadoDespertador('raro')).toBe('raro')
  })

  it('el relojito muestra el próximo vivo de esa sesión', () => {
    const items = [
      d({ id: '1'.repeat(32), cuando_texto: '18:00', vence: 1700009000 }),
      d({ id: '2'.repeat(32), cuando_texto: '15:30', vence: 1700001000 }),
      d({ id: '3'.repeat(32), cuando_texto: '10:00', vence: 1600000000, estado: 'entregado' }),
      d({ id: '4'.repeat(32), cuando_texto: '09:00', vence: 1600000000, destino: { pane_id: 'w9:p9', nombre: 'Otra' } }),
    ]
    expect(relojDe(items, 'w1:p1')).toBe('15:30')
    expect(relojDe(items, 'w5:p5')).toBe('')
  })

  it('los de evento van después de los de hora', () => {
    const items = [
      d({ id: '1'.repeat(32), cuando_texto: 'al terminar !12', vence: null, disparo: { tipo: 'pipeline_termina', mr: '7:12' } }),
      d({ id: '2'.repeat(32), cuando_texto: '15:30', vence: 1700001000 }),
    ]
    expect(relojDe(items, 'w1:p1')).toBe('15:30')
    expect(relojDe([items[0]], 'w1:p1')).toBe('al terminar !12')
  })
})
