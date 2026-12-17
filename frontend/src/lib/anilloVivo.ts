// El anillo como ser vivo: resortes, ruido y eventos sueltos a intervalos al azar, sin DOM. El azar entra por `rnd`
// y el tiempo por `dt`, así que cualquier corrida se repite en los tests. Port del `Avatar` del boceto.
import { COLORES_RESPALDO, firmaDe, fbm, noise, OBJETIVO, type EstadoAnillo, type Firma, type PoseAnillo, type Rgb } from './anillo'
import { estadoDeFila, type FilaEstado } from './estadoVisual'

export interface Resorte {
  x: number
  v: number
  target: number
  k: number
  c: number
}

/** Resorte con duración (s) y rebote (0 = sin rebote). */
export function crearResorte(x: number, duracion = 0.5, rebote = 0): Resorte {
  return { x, v: 0, target: x, k: ((2 * Math.PI) / duracion) ** 2, c: (4 * Math.PI * (1 - rebote)) / duracion }
}

export function pasoResorte(r: Resorte, dt: number): void {
  r.v += (-r.k * (r.x - r.target) - r.c * r.v) * dt
  r.x += r.v * dt
}

function snap(r: Resorte) {
  r.x = r.target
  r.v = 0
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

interface Evento {
  en: number
  f: () => void
}

export type TipoEvento = 'tiron' | 'pulso'

export interface AnilloVivo {
  id: string
  firma: Firma
  estado: EstadoAnillo
  urgente: boolean
  /** Tiempo propio (s). */
  t: number
  entra: number
  proximo: number
  eventos: Evento[]
  giro: number
  jx: number
  jy: number
  c: Resorte
  w: Resorte
  abre: Resorte
  glow: Resorte
  lean: Resorte
  pulso: Resorte
  vel: Resorte
  aparece: Resorte
  col: [Resorte, Resorte, Resorte]
  colores: Record<EstadoAnillo, Rgb>
  quieto: boolean
  rnd: () => number
  alEvento?: (tipo: TipoEvento, t: number) => void
}

export interface OpcionesVivo {
  rnd?: () => number
  colores?: Record<EstadoAnillo, Rgb>
  urgente?: boolean
  /** Ya estaba (montaje o re-render): sin entrada ni anticipación, y "terminó" arranca apagado. */
  montaje?: boolean
  alEvento?: (tipo: TipoEvento, t: number) => void
}

/** Terminó: se asienta y se aquieta, verde. */
const TERMINO_ESPERA_S = 2
const TERMINO_APAGA_S = 7
const PASO_MAX = 1 / 20
const SUBPASO = 1 / 60

const azar = (a: AnilloVivo, x: number, y: number) => x + a.rnd() * (y - x)

function resortes(a: AnilloVivo): Resorte[] {
  return [a.c, a.w, a.abre, a.glow, a.lean, a.pulso, a.vel, a.aparece, ...a.col]
}

function evento(a: AnilloVivo, dt: number, f: () => void) {
  a.eventos.push({ en: a.t + dt, f })
}

export function crearAnillo(id: string, estado: EstadoAnillo, o: OpcionesVivo = {}): AnilloVivo {
  const firma = firmaDe(id)
  const colores = o.colores ?? COLORES_RESPALDO
  const gris = colores.nada
  const a: AnilloVivo = {
    id,
    firma,
    estado: 'nada',
    urgente: !!o.urgente,
    // El tiempo propio arranca distinto para cada firma: dos anillos no laten juntos.
    t: (firma.seed % 400) / 10,
    entra: 0,
    proximo: 0,
    eventos: [],
    giro: 0.3,
    jx: 0,
    jy: 0,
    c: crearResorte(0, 0.9),
    w: crearResorte(0, 1.0, 0.1),
    abre: crearResorte(0, 1.1, 0.15),
    glow: crearResorte(0, 0.9),
    lean: crearResorte(0, 0.7, 0.3),
    pulso: crearResorte(0, 0.4, 0.35),
    vel: crearResorte(0, 1.2),
    aparece: crearResorte(o.montaje ? 1 : 0, 0.6, 0.2),
    col: [crearResorte(gris[0], 0.8), crearResorte(gris[1], 0.8), crearResorte(gris[2], 0.8)],
    colores,
    quieto: false,
    rnd: o.rnd ?? Math.random,
    alEvento: o.alEvento,
  }
  a.aparece.target = 1
  a.estado = estado
  a.entra = o.montaje && estado === 'termino' ? a.t - TERMINO_ESPERA_S - TERMINO_APAGA_S : a.t
  a.proximo = a.t + azar(a, 1.2, 2.4)
  if (o.montaje) {
    objetivos(a)
    for (const r of resortes(a)) snap(r)
  }
  return a
}

/** Cambia de estado con anticipación: se encoge un instante y después se abre. */
export function fijarEstado(a: AnilloVivo, estado: EstadoAnillo, urgente: boolean): void {
  a.urgente = urgente
  if (estado === a.estado) return
  const antes = a.estado
  a.estado = estado
  a.entra = a.t
  a.pulso.v -= 1.4
  evento(a, 0.12, () => {
    a.pulso.v += 3
  })
  if (antes === 'tetoca') a.lean.v -= 0.5
  a.proximo = a.t + azar(a, 1.2, 2.4)
}

function faseTermino(a: AnilloVivo) {
  return clamp((a.t - a.entra - TERMINO_ESPERA_S) / TERMINO_APAGA_S, 0, 1)
}

function objetivos(a: AnilloVivo) {
  const e = a.estado
  const urg = a.urgente && e === 'tetoca'
  const o = OBJETIVO[e]
  let T = { ...o }
  if (urg) T = { ...o, w: 0.06, glow: 1, vel: 0.9 }
  if (e === 'termino') {
    const f = 1 - faseTermino(a)
    // Se asienta y queda verde: el color es el aviso de «Terminó» (sin pastilla).
    T = { c: o.c, w: o.w * f, abre: o.abre * f, glow: o.glow * f, lean: 0, vel: o.vel * f + 0.05 }
  }
  a.c.target = T.c
  a.w.target = T.w
  a.abre.target = T.abre
  a.glow.target = T.glow
  a.lean.target = T.lean
  a.vel.target = T.vel
  const col = a.colores[e]
  a.col.forEach((r, i) => {
    r.target = col[i]
  })
}

function actualizar(a: AnilloVivo, dt: number) {
  a.t += dt
  const t = a.t
  for (let i = a.eventos.length - 1; i >= 0; i--) {
    if (t >= a.eventos[i].en) {
      const ev = a.eventos[i]
      a.eventos.splice(i, 1)
      ev.f()
    }
  }
  const e = a.estado
  const urg = a.urgente && e === 'tetoca'
  objetivos(a)
  if (t >= a.proximo) {
    if (urg) {
      a.pulso.v += 2.6
      evento(a, 0.18, () => {
        a.pulso.v += 1.8
      })
      a.proximo = t + azar(a, 0.75, 1.05)
      a.alEvento?.('pulso', t)
    } else if (e === 'tetoca') {
      a.lean.v -= 1.2
      evento(a, 0.14, () => {
        a.lean.v += 2.6
        a.pulso.v += 1.4
      })
      a.proximo = t + azar(a, 2.2, 4.8)
      a.alEvento?.('tiron', t)
    } else if (e === 'nada' || (e === 'termino' && faseTermino(a) >= 1)) {
      // Ya en mono: un latido mínimo y espaciado.
      a.pulso.v += 0.3
      a.proximo = t + azar(a, 7, 15)
    } else {
      a.pulso.v += 0.4
      a.proximo = t + azar(a, 3, 6)
    }
  }
  // El giro no es constante: la velocidad respira con ruido.
  a.giro += dt * a.vel.x * (1 + 0.4 * fbm(t * 0.3, a.firma.seed))
  a.jx = urg ? 0.035 * noise(t * 9, a.firma.seed + 3) : 0
  a.jy = urg ? 0.035 * noise(t * 9, a.firma.seed + 5) : 0
  for (const r of resortes(a)) pasoResorte(r, dt)
}

/** Avanza `dt` segundos (con tope y sub-pasos para que los resortes no exploten). */
export function pasoAnillo(a: AnilloVivo, dt: number): void {
  a.quieto = false
  const total = Math.min(Math.max(dt, 0), PASO_MAX)
  if (total <= 0) return
  const n = Math.ceil(total / SUBPASO - 1e-9)
  for (let i = 0; i < n; i++) actualizar(a, total / n)
}

/** Un cuadro quieto (reduced motion): llega a su objetivo sin moverse ni temblar. */
export function quietoAnillo(a: AnilloVivo): void {
  a.eventos = []
  if (a.estado === 'termino') a.entra = a.t - TERMINO_ESPERA_S - TERMINO_APAGA_S
  objetivos(a)
  a.aparece.target = Math.max(a.aparece.target, 0)
  for (const r of resortes(a)) snap(r)
  a.pulso.x = a.pulso.target = 0
  a.jx = a.jy = 0
  a.quieto = true
}

const QUIETO = 1e-3
const QUIETO_COLOR = 0.05

/** Nada que mover: mono quieto (o terminó ya apagado) con los resortes asentados. */
export function enReposoAnillo(a: AnilloVivo): boolean {
  if (a.eventos.length) return false
  if (a.estado === 'trabajando' || a.estado === 'tetoca') return false
  if (a.estado === 'termino' && faseTermino(a) < 1) return false
  for (const r of [a.c, a.w, a.abre, a.glow, a.lean, a.pulso, a.vel, a.aparece]) {
    if (Math.abs(r.v) > QUIETO || Math.abs(r.x - r.target) > QUIETO) return false
  }
  for (const r of a.col) if (Math.abs(r.v) > QUIETO_COLOR || Math.abs(r.x - r.target) > QUIETO_COLOR) return false
  return true
}

export function poseAnillo(a: AnilloVivo): PoseAnillo {
  return {
    firma: a.firma,
    t: a.t,
    c: a.c.x,
    glow: a.glow.x,
    w: a.w.x,
    abre: a.abre.x,
    lean: a.lean.x,
    pulso: a.pulso.x,
    giro: a.giro,
    jx: a.jx,
    jy: a.jy,
    col: [a.col[0].x, a.col[1].x, a.col[2].x],
    opacidad: clamp(a.aparece.x, 0, 1),
  }
}

/** Estado del anillo de una sesión del notch (te toca trabada es urgente). */
export function estadoAnilloDeSesion(s: { estado: 'te-toca' | 'trabajando' | 'termino' | 'tranquila'; traba: boolean }): { estado: EstadoAnillo; urgente: boolean } {
  if (s.estado === 'te-toca') return { estado: 'tetoca', urgente: s.traba }
  if (s.estado === 'trabajando') return { estado: 'trabajando', urgente: false }
  if (s.estado === 'termino') return { estado: 'termino', urgente: false }
  return { estado: 'nada', urgente: false }
}

/** Estado del anillo de una sesión de Colmena, con el mismo criterio que el notch (las abejas cuentan como trabajando). */
export function estadoAnilloDe(ag: FilaEstado): { estado: EstadoAnillo; urgente: boolean } {
  const e = estadoDeFila(ag)
  if (e === 'necesita' || e === 'trabada') return { estado: 'tetoca', urgente: Boolean(ag.traba) }
  if (e === 'trabajando') return { estado: 'trabajando', urgente: false }
  if (e === 'termino') return { estado: 'termino', urgente: false }
  return { estado: 'nada', urgente: false }
}
