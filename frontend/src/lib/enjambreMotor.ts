import type { ModoNotch } from './notchMovimiento'
// El enjambre del notch: el panal del logo, con una sesión en cada una de las 6 celdas alrededor del centro, sin DOM.
// Cada celda vive por su cuenta (anilloVivo); acá se decide quién entra, quién sale y el núcleo. El azar
// entra por `rnd` y el tiempo por `dt`: cualquier corrida se repite en los tests.
import { COLORES_RESPALDO, type EstadoAnillo, type PoseAnillo, type Rgb } from './anillo'
import {
  crearAnillo,
  crearResorte,
  enReposoAnillo,
  fijarEstado,
  pasoAnillo,
  pasoResorte,
  poseAnillo,
  quietoAnillo,
  type AnilloVivo,
  type Resorte,
} from './anilloVivo'
import type { AbejaSesion } from './enjambreLugares'

/** Lado de referencia de la colmena, en px: las posiciones y los radios están medidos sobre este lado. */
export const LADO_COLMENA = 50
/** Lado de la colmena en el notch cerrado: el círculo mide 44, como la pastilla de antes. */
export const LADO_CERRADO = 36
/** Lado de la colmena arriba del panel abierto. */
export const LADO_PANEL = 54

/**
 * Al pasar de cerrado a panel (o al revés) el lado cambia de golpe; el logo arranca con la escala del tamaño que
 * tenía y crece (o se achica) hasta 1, así se ve que es el mismo. Null si no hay ese cambio.
 */
export function escalaInicialLogo(antes: ModoNotch | undefined, ahora: ModoNotch): number | null {
  if (antes === 'cerrado' && ahora === 'panel') return LADO_CERRADO / LADO_PANEL
  if (antes === 'panel' && ahora === 'cerrado') return LADO_PANEL / LADO_CERRADO
  return null
}
/** Radio (al vértice) de cada celda en la colmena de 50 px: el panal del logo a 2/3, con su misma junta (~1,7 px). */
export const R_NOTCH = 6.7
/** Del centro a cada celda del anillo, en la misma proporción que el logo (lib/colmena.ts, panalGeo). */
export const DISTANCIA_PANAL = 13.3

/**
 * Centro del lugar en px de la colmena: del 0 al 5 alrededor del núcleo, desde arriba a la derecha y en el sentido del
 * reloj, como las celdas del logo. Un lugar negativo es el núcleo (el centro).
 */
export function lugarXY(lugar: number): { x: number; y: number } {
  const c = LADO_COLMENA / 2
  if (lugar < 0) return { x: c, y: c }
  const a = -Math.PI / 3 + (lugar * Math.PI) / 3
  return { x: c + DISTANCIA_PANAL * Math.cos(a), y: c + DISTANCIA_PANAL * Math.sin(a) }
}

export interface MiembroNotch {
  /** session_id de la sesión que ocupa la celda. */
  id: string
  lugar: number
  anillo: AnilloVivo
  saliendo: boolean
}

export interface Enjambre {
  miembros: MiembroNotch[]
  /** Alguna te toca urgente. */
  urgente: boolean
  /** Tiempo del enjambre (s): mueve la luz que recorre las celdas y el latido del núcleo. */
  t: number
  /** Latido del núcleo cuando suelta un botón del panel (sin sesiones, salen del centro). */
  pulsoNucleo: Resorte
  rnd: () => number
  colores: Record<EstadoAnillo, Rgb>
}

export interface Hueco {
  x: number
  y: number
  h: number
  ancho: number
}

export interface PoseNotch {
  id: string
  x: number
  y: number
  R: number
  pose: PoseAnillo
}

const ESTADO_DE: Record<AbejaSesion['estado'], EstadoAnillo> = {
  'te-toca': 'tetoca',
  trabajando: 'trabajando',
  termino: 'termino',
  tranquila: 'nada',
}
const PASO_MAX = 1 / 20

export function crearEnjambre(rnd: () => number = Math.random, colores: Record<EstadoAnillo, Rgb> = COLORES_RESPALDO): Enjambre {
  return { miembros: [], urgente: false, t: 0, pulsoNucleo: crearResorte(0, 0.4, 0.35), rnd, colores }
}

/** Colores nuevos (tokens leídos del tema): todos los anillos los toman. */
export function fijarColores(e: Enjambre, colores: Record<EstadoAnillo, Rgb>): void {
  e.colores = colores
  for (const m of e.miembros) m.anillo.colores = colores
}

function crearMiembro(e: Enjambre, s: AbejaSesion, entrar: boolean): MiembroNotch {
  return {
    id: s.session_id,
    lugar: s.lugar,
    anillo: crearAnillo(s.pane_id, ESTADO_DE[s.estado], { rnd: e.rnd, colores: e.colores, urgente: s.urgente, montaje: !entrar }),
    saliendo: false,
  }
}

/** Entra, sale o cambia de estado según las sesiones. `entrar = false` las pone ya en su lugar (montaje). */
export function sincronizar(e: Enjambre, abejas: readonly AbejaSesion[], entrar = true): void {
  const ids = new Set(abejas.map((a) => a.session_id))
  for (const m of e.miembros) {
    if (!ids.has(m.id) && !m.saliendo) {
      m.saliendo = true
      m.anillo.aparece.target = 0
    }
  }
  for (const s of abejas) {
    const m = e.miembros.find((x) => x.id === s.session_id)
    if (!m) {
      e.miembros.push(crearMiembro(e, s, entrar))
      continue
    }
    if (m.saliendo) {
      m.saliendo = false
      m.anillo.aparece.target = 1
    }
    m.lugar = s.lugar
    fijarEstado(m.anillo, ESTADO_DE[s.estado], s.urgente)
  }
  e.miembros.sort((a, b) => a.lugar - b.lugar)
  e.urgente = e.miembros.some((m) => !m.saliendo && m.anillo.urgente && m.anillo.estado === 'tetoca')
}

/** Avanza el enjambre `dt` segundos. */
export function paso(e: Enjambre, dt: number): void {
  const total = Math.min(Math.max(dt, 0), PASO_MAX)
  if (total <= 0) return
  e.t += total
  pasoResorte(e.pulsoNucleo, total)
  for (const m of e.miembros) {
    pasoAnillo(m.anillo, total)
  }
  e.miembros = e.miembros.filter((m) => !(m.saliendo && m.anillo.aparece.x < 0.02))
}

/** Alguien te espera (y no se está yendo). */
const alguienEspera = (e: Enjambre) => e.miembros.some((m) => !m.saliendo && m.anillo.estado === 'tetoca')

/** Un cuadro quieto (reduced motion): cada uno en su lugar y con su color, sin movimiento. */
export function cuadroQuieto(e: Enjambre): void {
  e.miembros = e.miembros.filter((m) => !m.saliendo)
  for (const m of e.miembros) {
    quietoAnillo(m.anillo)
    m.anillo.aparece.x = m.anillo.aparece.target = 1
  }
}

const QUIETO = 1e-3
const asentado = (r: Resorte) => Math.abs(r.v) < QUIETO && Math.abs(r.x - r.target) < QUIETO

/** Nada que mover: el bucle puede dormir hasta que cambien las sesiones. */
export function enReposo(e: Enjambre): boolean {
  if (!asentado(e.pulsoNucleo)) return false
  for (const m of e.miembros) {
    if (m.saliendo) return false
    if (!enReposoAnillo(m.anillo)) return false
  }
  return true
}

/** La celda del lugar late (cuando suelta una acción del panel); un lugar negativo, el núcleo. Devuelve si latió. */
export function latir(e: Enjambre, lugar: number): boolean {
  if (lugar < 0) {
    e.pulsoNucleo.v += 10
    return true
  }
  const m = e.miembros.find((x) => x.lugar === lugar && !x.saliendo)
  if (!m) return false
  m.anillo.pulso.v += 2.4
  return true
}

/** Dónde y cómo se dibuja cada anillo, en px del lienzo. */
export function poses(e: Enjambre, hueco: Hueco): PoseNotch[] {
  const k = hueco.h / LADO_COLMENA
  return e.miembros.map((m) => {
    const l = lugarXY(m.lugar)
    const pose = poseAnillo(m.anillo)
    const ap = Math.min(Math.max(m.anillo.aparece.x, 0), 1.2)
    pose.opacidad = Math.min(Math.max(pose.opacidad, 0), 1)
    return {
      id: m.id,
      x: hueco.x + l.x * k,
      y: hueco.y + l.y * k,
      R: R_NOTCH * k * (0.6 + 0.4 * ap),
      pose,
    }
  })
}

export interface Nucleo {
  x: number
  y: number
  R: number
  /** 0 la tinta del logo … 1 miel (alguien te espera). */
  miel: number
  escala: number
}

export interface VistaPanal {
  /** El notch cerrado: el logo quieto con luz. Abierto, las celdas son los avatares. */
  cerrado: boolean
  /** Sin movimiento (reduced motion o sin conexión): nada late ni corre. */
  quieto: boolean
}

/** Latido de 0 a 1, con la forma del de la propuesta (sube y baja suave, 1,2 por segundo). */
const latido = (t: number) => 0.5 + 0.5 * Math.sin(t * 1.2 * Math.PI * 2)

/** El centro del panal: la tinta del logo, o miel si alguien espera; cerrado y con movimiento, late. */
export function nucleo(e: Enjambre, hueco: Hueco, vista: VistaPanal): Nucleo {
  const k = hueco.h / LADO_COLMENA
  const c = lugarXY(-1)
  const miel = alguienEspera(e) ? 1 : 0
  const late = !vista.quieto && vista.cerrado && miel ? 0.1 * latido(e.t) : 0
  const pulso = vista.quieto ? 0 : 0.25 * Math.max(-1, Math.min(1, e.pulsoNucleo.x))
  return { x: hueco.x + c.x * k, y: hueco.y + c.y * k, R: R_NOTCH * k, miel, escala: 1 + late + pulso }
}

/** Celdas por segundo que avanza la luz en su ronda por el anillo. */
const RONDA_CELDAS_S = 2.2
/** Opacidad de una celda que trabaja cuando la luz no está en ella (y la de todas, quieto). */
const PISO_RONDA = 0.55
const QUIETO_RONDA = 0.85

/** Cuánto ilumina la ronda a la celda del lugar: sube y baja mientras la luz pasa por ella, 0 el resto. */
function luzRonda(t: number, lugar: number): number {
  const fase = (t * RONDA_CELDAS_S) % 6
  const d = (((lugar - Math.floor(fase)) % 6) + 6) % 6
  return d === 0 ? Math.sin((fase % 1) * Math.PI) : 0
}

/**
 * Las celdas que se encienden en el notch cerrado: las activas, quietas (sin pulso, respiración ni temblor). Te toca
 * no se pinta aparte (lo dice el núcleo en miel) y el reposo queda en el gris tenue del fondo. Las que trabajan las
 * recorre una luz suave en ronda.
 */
export function posesCerrado(e: Enjambre, hueco: Hueco, quieto: boolean): PoseNotch[] {
  const out: PoseNotch[] = []
  for (const p of poses(e, hueco)) {
    const m = e.miembros.find((x) => x.id === p.id)!
    const estado = m.anillo.estado
    if (estado === 'tetoca' || estado === 'nada') continue
    const brillo = estado !== 'trabajando' ? 1 : quieto ? QUIETO_RONDA : PISO_RONDA + (1 - PISO_RONDA) * luzRonda(e.t, m.lugar)
    out.push({ ...p, pose: { ...p.pose, pulso: 0, abre: 0, lean: 0, jx: 0, jy: 0, opacidad: p.pose.opacidad * brillo } })
  }
  return out
}
