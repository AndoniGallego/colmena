export type Muestra = { t: number; p: number }

const VENTANA_MS = 80
const DUR_MIN = 0.22
const DUR_MAX = 0.5
const PENDIENTE_MAX = 3

/** Dónde terminaría el dedo si siguiera frenando solo: vel en px/ms, k en segundos. */
export function proyectar(pos: number, vel: number, k = 0.18): number {
  return pos + vel * 1000 * k
}

/** Pendiente (px/ms) por mínimos cuadrados de las muestras de los últimos 80 ms; 0 si el dedo se frenó antes de `ahora`. */
export function velocidad(muestras: Muestra[], ahora?: number): number {
  const ultima = muestras[muestras.length - 1]
  if (!ultima) return 0
  if (ahora !== undefined && ahora - ultima.t > VENTANA_MS) return 0
  const m = muestras.filter((s) => ultima.t - s.t <= VENTANA_MS)
  if (m.length < 2) return 0
  const n = m.length
  const mt = m.reduce((a, s) => a + s.t, 0) / n
  const mp = m.reduce((a, s) => a + s.p, 0) / n
  let cov = 0
  let varT = 0
  for (const s of m) {
    cov += (s.t - mt) * (s.p - mp)
    varT += (s.t - mt) ** 2
  }
  return varT > 0 ? cov / varT : 0
}

/**
 * Tween de GSAP que sale con la velocidad del dedo. La curva es un Hermite cúbico de 0 a 1 con pendiente inicial
 * vel*duracion/distancia (acotada a 0..3 para que no se pase) y pendiente final 0; la duración sale de la distancia
 * y la velocidad, entre 0.22 y 0.5 s. `vel` (px/ms) va en el mismo eje que desde->hasta.
 */
export function resorte(desde: number, hasta: number, vel: number): { duration: number; ease: (p: number) => number } {
  const d = Math.abs(hasta - desde)
  const hacia = Math.max(0, vel * Math.sign(hasta - desde))
  const duration = Math.min(DUR_MAX, Math.max(DUR_MIN, (d / (Math.max(hacia, 0.3) * 1000)) * 1.2))
  const m0 = d > 0 ? Math.min(PENDIENTE_MAX, (hacia * duration * 1000) / d) : 0
  const ease = (p: number) => {
    if (p <= 0) return 0
    if (p >= 1) return 1
    const p2 = p * p
    const p3 = p2 * p
    return (p3 - 2 * p2 + p) * m0 + (-2 * p3 + 3 * p2)
  }
  return { duration, ease }
}
