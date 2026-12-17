import { describe, expect, it } from 'vitest'
import { COLORES_RESPALDO } from './anillo'
import {
  estadoAnilloDeSesion,
  crearAnillo,
  crearResorte,
  enReposoAnillo,
  estadoAnilloDe,
  fijarEstado,
  pasoAnillo,
  pasoResorte,
  poseAnillo,
  quietoAnillo,
} from './anilloVivo'

function azar(semilla = 7) {
  let s = semilla
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

const correr = (a: ReturnType<typeof crearAnillo>, s: number, dt = 1 / 30) => {
  for (let i = 0; i < Math.round(s / dt); i++) pasoAnillo(a, dt)
}

describe('resortes', () => {
  it('converge al objetivo', () => {
    const r = crearResorte(0, 0.5)
    r.target = 1
    for (let i = 0; i < 120; i++) pasoResorte(r, 1 / 60)
    expect(r.x).toBeCloseTo(1, 2)
  })
})

describe('anilloVivo', () => {
  it('trabajando se tiñe, se abre y gira', () => {
    const a = crearAnillo('p1', 'nada', { rnd: azar(), montaje: true })
    fijarEstado(a, 'trabajando', false)
    const giro0 = poseAnillo(a).giro
    correr(a, 3)
    const p = poseAnillo(a)
    expect(p.c).toBeGreaterThan(0.95)
    expect(p.abre).toBeGreaterThan(0.9)
    expect(p.glow).toBeGreaterThan(0.4)
    expect(p.giro - giro0).toBeGreaterThan(1)
    expect(p.col[2]).toBeCloseTo(COLORES_RESPALDO.trabajando[2], 0)
  })

  it('te toca se inclina hacia el texto en ámbar', () => {
    const a = crearAnillo('p1', 'nada', { rnd: azar(), montaje: true })
    fijarEstado(a, 'tetoca', false)
    correr(a, 3)
    const p = poseAnillo(a)
    expect(p.lean).toBeGreaterThan(0.6)
    expect(p.col[0]).toBeGreaterThan(200)
  })

  it('terminó se asienta en verde, se aquieta en ~9 s y sigue verde', () => {
    const a = crearAnillo('p1', 'trabajando', { rnd: azar(), montaje: true })
    fijarEstado(a, 'termino', false)
    correr(a, 2)
    expect(poseAnillo(a).c).toBeGreaterThan(0.8)
    expect(poseAnillo(a).col[1]).toBeGreaterThan(200)
    correr(a, 9)
    expect(poseAnillo(a).c).toBeGreaterThan(0.8)
    let t = 0
    while (!enReposoAnillo(a) && t < 20) {
      pasoAnillo(a, 1 / 30)
      t += 1 / 30
    }
    expect(enReposoAnillo(a)).toBe(true)
    expect(poseAnillo(a).c).toBeGreaterThan(0.8)
    expect(poseAnillo(a).col[1]).toBeGreaterThan(200)
  })

  it('montado ya en terminó arranca verde y quieto (no festeja de nuevo al re-renderizar)', () => {
    const a = crearAnillo('p1', 'termino', { rnd: azar(), montaje: true })
    expect(poseAnillo(a).c).toBeGreaterThan(0.8)
    expect(enReposoAnillo(a)).toBe(true)
  })

  it('el cambio de estado anticipa: se encoge antes de abrirse', () => {
    const a = crearAnillo('p1', 'nada', { rnd: azar(), montaje: true })
    fijarEstado(a, 'trabajando', false)
    pasoAnillo(a, 0.05)
    expect(poseAnillo(a).pulso).toBeLessThan(0)
    correr(a, 0.3)
    expect(poseAnillo(a).pulso).toBeGreaterThan(0)
  })

  it('sin intervalos fijos: los tirones de te toca caen a intervalos al azar', () => {
    const tiempos: number[] = []
    const a = crearAnillo('p1', 'tetoca', { rnd: azar(3), montaje: true, alEvento: (_tipo, t) => tiempos.push(t) })
    correr(a, 30)
    expect(tiempos.length).toBeGreaterThan(4)
    const dif = tiempos.slice(1).map((t, i) => t - tiempos[i])
    expect(Math.max(...dif) - Math.min(...dif)).toBeGreaterThan(0.5)
    for (const d of dif) expect(d).toBeGreaterThanOrEqual(2.2 - 0.05)
  })

  it('urgente tiembla y late más seguido', () => {
    const normal: number[] = []
    const urg: number[] = []
    const a = crearAnillo('p1', 'tetoca', { rnd: azar(3), montaje: true, alEvento: (_e, t) => normal.push(t) })
    const b = crearAnillo('p1', 'tetoca', { rnd: azar(3), montaje: true, urgente: true, alEvento: (_e, t) => urg.push(t) })
    let temblor = 0
    for (let i = 0; i < 300; i++) {
      pasoAnillo(a, 1 / 30)
      pasoAnillo(b, 1 / 30)
      temblor = Math.max(temblor, Math.abs(poseAnillo(b).jx))
      expect(poseAnillo(a).jx).toBe(0)
    }
    expect(temblor).toBeGreaterThan(0.005)
    expect(urg.length).toBeGreaterThan(normal.length * 2)
  })

  it('reposo: nada quieto duerme; trabajando y te toca no', () => {
    const a = crearAnillo('p1', 'nada', { rnd: azar(), montaje: true })
    expect(enReposoAnillo(a)).toBe(true)
    fijarEstado(a, 'trabajando', false)
    expect(enReposoAnillo(a)).toBe(false)
    const b = crearAnillo('p2', 'tetoca', { rnd: azar(), montaje: true })
    expect(enReposoAnillo(b)).toBe(false)
    fijarEstado(a, 'nada', false)
    correr(a, 4)
    expect(enReposoAnillo(a)).toBe(true)
  })

  it('cuadro quieto: llega al objetivo sin pasos y no tiembla', () => {
    const a = crearAnillo('p1', 'nada', { rnd: azar(), montaje: true, urgente: true })
    fijarEstado(a, 'tetoca', true)
    quietoAnillo(a)
    const p = poseAnillo(a)
    expect(p.c).toBe(1)
    expect(p.lean).toBe(1)
    expect(p.pulso).toBe(0)
    expect(p.jx).toBe(0)
  })

  it('la firma sale del id y el tiempo propio no depende del reloj', () => {
    const a = crearAnillo('terminal_4', 'nada', { rnd: azar() })
    const b = crearAnillo('terminal_4', 'nada', { rnd: azar() })
    expect(a.firma).toEqual(b.firma)
    expect(a.t).toBe(b.t)
  })

  it('entra apareciendo si no es montaje', () => {
    const a = crearAnillo('p1', 'trabajando', { rnd: azar() })
    expect(poseAnillo(a).opacidad).toBeLessThan(0.1)
    correr(a, 1)
    expect(poseAnillo(a).opacidad).toBeGreaterThan(0.9)
  })
})

describe('estadoAnilloDe', () => {
  it('mapea la fila de Colmena', () => {
    expect(estadoAnilloDe({ asks_user: false, status: 'blocked' })).toEqual({ estado: 'tetoca', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'blocked', traba: { motivo: 'x' } as never })).toEqual({ estado: 'tetoca', urgente: true })
    expect(estadoAnilloDe({ status: 'idle', asks_user: true })).toEqual({ estado: 'tetoca', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'working' })).toEqual({ estado: 'trabajando', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'done' })).toEqual({ estado: 'nada', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'done', termino: true })).toEqual({ estado: 'termino', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'working', traba: { motivo: 'x' } as never })).toEqual({ estado: 'tetoca', urgente: true })
    expect(estadoAnilloDe({ asks_user: false, status: 'idle' })).toEqual({ estado: 'nada', urgente: false })
    expect(estadoAnilloDe({ asks_user: false, status: 'unknown' })).toEqual({ estado: 'nada', urgente: false })
  })
})

describe('estadoAnilloDeSesion', () => {
  it('mapea la sesión del notch', () => {
    expect(estadoAnilloDeSesion({ estado: 'te-toca', traba: false })).toEqual({ estado: 'tetoca', urgente: false })
    expect(estadoAnilloDeSesion({ estado: 'te-toca', traba: true })).toEqual({ estado: 'tetoca', urgente: true })
    expect(estadoAnilloDeSesion({ estado: 'trabajando', traba: false })).toEqual({ estado: 'trabajando', urgente: false })
    expect(estadoAnilloDeSesion({ estado: 'termino', traba: false })).toEqual({ estado: 'termino', urgente: false })
    expect(estadoAnilloDeSesion({ estado: 'tranquila', traba: false })).toEqual({ estado: 'nada', urgente: false })
  })
})
