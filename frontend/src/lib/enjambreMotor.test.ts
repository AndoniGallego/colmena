import { describe, expect, it } from 'vitest'
import { firmaDe } from './anillo'
import { panalGeo } from './colmena'
import type { AbejaSesion } from './enjambreLugares'
import {
  escalaInicialLogo,
  LADO_CERRADO,
  LADO_PANEL,
  crearEnjambre,
  cuadroQuieto,
  enReposo,
  latir,
  DISTANCIA_PANAL,
  lugarXY,
  nucleo,
  paso,
  poses,
  posesCerrado,
  R_NOTCH,
  sincronizar,
  type Enjambre,
} from './enjambreMotor'

// Azar con semilla (mulberry32): mismo número, misma corrida.
function semilla(n: number) {
  let a = n >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HUECO = { x: 10, y: 10, h: 50, ancho: 50 }
const DT = 1 / 60

function correr(e: Enjambre, s: number, cada?: (t: number) => void) {
  const n = Math.round(s / DT)
  for (let i = 0; i < n; i++) {
    paso(e, DT)
    cada?.((i + 1) * DT)
  }
}

const ab = (lugar: number, estado: AbejaSesion['estado'], over: Partial<AbejaSesion> = {}): AbejaSesion => ({
  lugar,
  session_id: `s${lugar}`,
  pane_id: `terminal_${lugar}`,
  estado,
  desdeMs: estado === 'te-toca' ? 1000 + lugar : null,
  urgente: false,
  ...over,
})

const poseDe = (e: Enjambre, id: string) => poses(e, HUECO).find((p) => p.id === id)!
const xLugar = (lugar: number) => HUECO.x + lugarXY(lugar).x
const yLugar = (lugar: number) => HUECO.y + lugarXY(lugar).y

describe('enjambre de anillos', () => {
  it('seis lugares en panal alrededor del centro (como las celdas del logo), desde arriba a la derecha', () => {
    expect(lugarXY(-1)).toEqual({ x: 25, y: 25 })
    const d = (i: number) => Math.hypot(lugarXY(i).x - 25, lugarXY(i).y - 25)
    for (let i = 0; i < 6; i++) expect(d(i)).toBeCloseTo(DISTANCIA_PANAL, 6)
    expect(lugarXY(0).x).toBeGreaterThan(25)
    expect(lugarXY(0).y).toBeLessThan(25)
    expect(lugarXY(1).y).toBeCloseTo(25, 6)
    expect(lugarXY(1).x).toBeGreaterThan(25)
    expect(lugarXY(2).y).toBeGreaterThan(25)
    // Celdas con punta arriba: entre las caras de dos vecinos queda la junta del logo, sin pisarse.
    const junta = Math.hypot(lugarXY(0).x - lugarXY(1).x, lugarXY(0).y - lugarXY(1).y) - Math.sqrt(3) * R_NOTCH
    expect(junta).toBeGreaterThan(1.4)
    expect(junta).toBeLessThan(2.2)
    // Las mismas proporciones que el panal del logo (paso / radio).
    const logo = panalGeo()
    expect(DISTANCIA_PANAL / R_NOTCH).toBeCloseTo(Math.hypot(logo.ring[0].x - 32, logo.ring[0].y - 32) / logo.r, 1)
    // Todo el panal entra holgado en el círculo del notch cerrado (56 px): como el logo, con aire alrededor.
    expect(DISTANCIA_PANAL + R_NOTCH).toBeLessThan(22)
    // Latiendo (te toca crece hasta un 7 %) dos vecinos tampoco se tocan.
    expect(Math.sqrt(3) * R_NOTCH * 1.07).toBeLessThan(DISTANCIA_PANAL)
  })

  it('cada anillo tiene la firma de su pane, no la de su nombre ni su lugar', () => {
    const e = crearEnjambre(semilla(1))
    sincronizar(e, [ab(0, 'tranquila', { pane_id: 'terminal_9' })], false)
    expect(poseDe(e, 's0').pose.firma).toEqual(firmaDe('terminal_9'))
  })

  it('sin entrada, arranca en su lugar y visible', () => {
    const e = crearEnjambre(semilla(1))
    sincronizar(e, [ab(1, 'tranquila')], false)
    const p = poseDe(e, 's1')
    expect(p.x).toBeCloseTo(xLugar(1), 6)
    expect(p.y).toBeCloseTo(yLugar(1), 6)
    expect(p.pose.opacidad).toBe(1)
    expect(p.R).toBeCloseTo(R_NOTCH, 6)
  })

  it('la que entra aparece en su lugar', () => {
    const e = crearEnjambre(semilla(1))
    sincronizar(e, [ab(2, 'trabajando')])
    expect(poseDe(e, 's2').pose.opacidad).toBeLessThan(0.2)
    correr(e, 2)
    const p = poseDe(e, 's2')
    expect(p.pose.opacidad).toBeGreaterThan(0.95)
    expect(p.x).toBeCloseTo(xLugar(2), 3)
  })

  it('la que sale se desvanece y se borra; las otras no se mueven', () => {
    const e = crearEnjambre(semilla(2))
    sincronizar(e, [ab(0, 'trabajando'), ab(1, 'trabajando'), ab(3, 'trabajando')], false)
    sincronizar(e, [ab(0, 'trabajando'), ab(3, 'trabajando')])
    correr(e, 2, () => {
      expect(poseDe(e, 's0').x).toBeCloseTo(xLugar(0), 6)
      expect(poseDe(e, 's3').x).toBeCloseTo(xLugar(3), 6)
    })
    expect(e.miembros.map((b) => [b.id, b.lugar])).toEqual([
      ['s0', 0],
      ['s3', 3],
    ])
  })

  it('la que vuelve mientras se iba deja de irse', () => {
    const e = crearEnjambre(semilla(2))
    sincronizar(e, [ab(0, 'tranquila')], false)
    sincronizar(e, [])
    paso(e, DT)
    sincronizar(e, [ab(0, 'tranquila')])
    correr(e, 2)
    expect(e.miembros).toHaveLength(1)
    expect(poseDe(e, 's0').pose.opacidad).toBeGreaterThan(0.95)
  })

  it('el estado de la sesión llega al anillo, y la urgencia es de cada uno', () => {
    const e = crearEnjambre(semilla(3))
    sincronizar(e, [ab(0, 'trabajando'), ab(1, 'te-toca', { urgente: true }), ab(2, 'te-toca')], false)
    let tiembla1 = 0
    let tiembla2 = 0
    correr(e, 3, () => {
      tiembla1 = Math.max(tiembla1, Math.abs(poseDe(e, 's1').pose.jx))
      tiembla2 = Math.max(tiembla2, Math.abs(poseDe(e, 's2').pose.jx))
    })
    expect(poseDe(e, 's0').pose.c).toBeGreaterThan(0.95)
    expect(poseDe(e, 's1').pose.lean).toBeGreaterThan(0.5)
    expect(tiembla1).toBeGreaterThan(0.005)
    expect(tiembla2).toBe(0)
    expect(e.urgente).toBe(true)
  })

  it('reposo: tranquilas duermen; una que trabaja no; terminó apagada también duerme', () => {
    const e = crearEnjambre(semilla(8))
    sincronizar(e, [ab(0, 'tranquila'), ab(1, 'tranquila')])
    correr(e, 3)
    expect(enReposo(e)).toBe(true)
    sincronizar(e, [ab(0, 'tranquila'), ab(1, 'trabajando')])
    expect(enReposo(e)).toBe(false)
    sincronizar(e, [ab(0, 'tranquila'), ab(1, 'termino')])
    let t = 0
    while (!enReposo(e) && t < 25) {
      paso(e, DT)
      t += DT
    }
    expect(t).toBeGreaterThan(8)
    expect(enReposo(e)).toBe(true)
  })

  it('cuadroQuieto: estable sin pasos, cada uno en su lugar', () => {
    const e = crearEnjambre(semilla(10))
    sincronizar(e, [ab(0, 'trabajando'), ab(1, 'te-toca', { urgente: true }), ab(2, 'termino'), ab(3, 'tranquila')])
    correr(e, 1.5)
    cuadroQuieto(e)
    const a = poses(e, HUECO)
    expect(poses(e, HUECO)).toEqual(a)
    expect(a).toHaveLength(4)
    for (const p of a) expect(p.pose.opacidad).toBe(1)
    expect(a.find((p) => p.id === 's3')!.x).toBeCloseTo(xLugar(3), 6)
    expect(a.every((p) => p.pose.jx === 0 && p.pose.pulso === 0)).toBe(true)
  })

  it('latir el centro (-1, de donde salen los botones sin sesiones) hace latir el núcleo', () => {
    const e = crearEnjambre(semilla(1))
    expect(latir(e, -1)).toBe(true)
    paso(e, 1 / 60)
    expect(enReposo(e)).toBe(false)
    const escalas: number[] = []
    correr(e, 0.4, () => escalas.push(nucleo(e, HUECO, { cerrado: false, quieto: false }).escala))
    expect(Math.max(...escalas)).toBeGreaterThan(1.03)
    expect(Math.max(...escalas)).toBeLessThan(1.15)
  })

  it('latir hace latir el anillo de ese lugar (y no a los otros)', () => {
    const e = crearEnjambre(semilla(1))
    sincronizar(e, [ab(0, 'tranquila'), ab(3, 'tranquila')], false)
    expect(latir(e, 3)).toBe(true)
    expect(latir(e, 5)).toBe(false)
    paso(e, 1 / 30)
    expect(Math.abs(poseDe(e, 's3').pose.pulso)).toBeGreaterThan(0.01)
    expect(Math.abs(poseDe(e, 's0').pose.pulso)).toBeLessThan(0.01)
  })
})

// Notch cerrado = el logo del panal quieto con luz (propuesta C que eligió Ando).
describe('notch cerrado: el panal quieto con luz', () => {
  const montado = (abejas: AbejaSesion[]) => {
    const e = crearEnjambre(semilla(3))
    sincronizar(e, abejas, false)
    return e
  }

  it('el centro es la tinta del logo; si alguien espera, se pone miel y late', () => {
    const e = montado([ab(0, 'trabajando'), ab(1, 'tranquila')])
    const n = nucleo(e, HUECO, { cerrado: true, quieto: false })
    expect(n).toMatchObject({ x: 35, y: 35, miel: 0 })
    expect(n.R).toBeCloseTo(R_NOTCH, 6)
    sincronizar(e, [ab(0, 'trabajando'), ab(1, 'te-toca')])
    const escalas: number[] = []
    correr(e, 1.2, () => escalas.push(nucleo(e, HUECO, { cerrado: true, quieto: false }).escala))
    expect(nucleo(e, HUECO, { cerrado: true, quieto: false }).miel).toBe(1)
    expect(Math.max(...escalas)).toBeGreaterThan(1.06)
    expect(Math.min(...escalas)).toBeLessThan(1.02)
  })

  it('quieto (sin movimiento) el centro miel no late', () => {
    const e = montado([ab(1, 'te-toca')])
    correr(e, 0.4)
    expect(nucleo(e, HUECO, { cerrado: true, quieto: true })).toMatchObject({ miel: 1, escala: 1 })
  })

  it('las celdas encendidas son las activas: te toca y reposo no se pintan aparte', () => {
    const e = montado([ab(0, 'trabajando'), ab(1, 'te-toca'), ab(2, 'termino'), ab(3, 'tranquila')])
    const ids = posesCerrado(e, HUECO, false).map((p) => p.id)
    expect(ids).toEqual(['s0', 's2'])
  })

  it('las celdas no se mueven ni laten: sin pulso, respiración ni temblor', () => {
    const e = montado([ab(0, 'trabajando'), ab(2, 'termino')])
    correr(e, 1)
    for (const p of posesCerrado(e, HUECO, false)) {
      expect(p.pose).toMatchObject({ pulso: 0, abre: 0, lean: 0, jx: 0, jy: 0 })
      expect(p.R).toBeCloseTo(R_NOTCH, 6)
      expect(p.x).toBeCloseTo(xLugar(Number(p.id.slice(1))), 6)
    }
  })

  it('una luz suave recorre en ronda las que trabajan: cada una se prende de a turnos', () => {
    const e = montado([ab(0, 'trabajando'), ab(3, 'trabajando')])
    const alfas: Record<string, number[]> = { s0: [], s3: [] }
    correr(e, 3, () => {
      for (const p of posesCerrado(e, HUECO, false)) alfas[p.id].push(p.pose.opacidad)
    })
    for (const id of ['s0', 's3']) {
      expect(Math.max(...alfas[id])).toBeGreaterThan(0.95)
      expect(Math.min(...alfas[id])).toBeLessThan(0.6)
    }
    // No al mismo tiempo: cuando una está en su pico, la otra está apagada.
    const pico = alfas.s0.indexOf(Math.max(...alfas.s0))
    expect(alfas.s3[pico]).toBeLessThan(0.6)
  })

  it('quieto, la luz no corre: las que trabajan quedan parejas', () => {
    const e = montado([ab(0, 'trabajando'), ab(3, 'trabajando')])
    cuadroQuieto(e)
    const a = posesCerrado(e, HUECO, true).map((p) => p.pose.opacidad)
    correr(e, 0.5)
    cuadroQuieto(e)
    expect(posesCerrado(e, HUECO, true).map((p) => p.pose.opacidad)).toEqual(a)
    expect(a[0]).toBe(a[1])
  })
})

describe('escalaInicialLogo', () => {
  it('al abrir, el logo arranca del tamaño cerrado y crece; al cerrar, arranca del abierto y se achica', () => {
    expect(escalaInicialLogo('cerrado', 'panel')).toBeCloseTo(LADO_CERRADO / LADO_PANEL)
    expect(escalaInicialLogo('panel', 'cerrado')).toBeCloseTo(LADO_PANEL / LADO_CERRADO)
  })
  it('sin cambio entre cerrado y panel, no hay crecimiento', () => {
    expect(escalaInicialLogo(undefined, 'cerrado')).toBeNull()
    expect(escalaInicialLogo('panel', 'panel')).toBeNull()
    expect(escalaInicialLogo('cerrado', 'aviso')).toBeNull()
  })
})
