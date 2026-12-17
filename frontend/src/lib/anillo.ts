// Avatar de cada sesión: una celda del panal (hexágono lleno con punta arriba, como las del logo), pastel del color de
// su estado y con un brillo suave del mismo color; gris sólido en reposo. El nombre "anillo" quedó de versiones
// anteriores. Canvas 2D, sin imports.

export type Rgb = readonly [number, number, number]
export type EstadoAnillo = 'nada' | 'trabajando' | 'tetoca' | 'termino'

/** Token de styles/base.css por estado. */
export const TOKEN_ESTADO: Record<EstadoAnillo, string> = {
  nada: '--st-idle',
  trabajando: '--st-working',
  tetoca: '--miel',
  termino: '--st-done',
}

/** Los tokens del tema oscuro (los verifica un test contra base.css); quien dibuja lee los vivos. */
export const COLORES_RESPALDO: Record<EstadoAnillo, Rgb> = {
  nada: [124, 130, 124],
  trabajando: [106, 214, 242],
  tetoca: [242, 179, 61],
  termino: [121, 214, 160],
}

export interface Firma {
  /** 2 a 5. */
  lobulos: number
  fase: number
  /** Relativo al radio: aro fino. */
  grosor: number
  /** Orientación en el plano. */
  psi: number
  /** Cuánto se ve "desde arriba". */
  beta: number
  /** Separación de los dos trazos en reposo. */
  abre: number
  corte: [number, number]
  largoCorte: [number, number]
  /** Ondulación propia en reposo. */
  deforma: number
  seed: number
}

export interface PoseAnillo {
  firma: Firma
  /** Tiempo propio (s): mueve la ondulación y el espectro. */
  t: number
  /** 0 mono … 1 color del estado. */
  c: number
  glow: number
  /** Ondulación. */
  w: number
  /** Cuánto se separan los dos trazos. */
  abre: number
  /** Inclinación hacia el texto (te toca). */
  lean: number
  pulso: number
  /** Ángulo de giro del globo. */
  giro: number
  /** Temblor (relativo al radio). */
  jx: number
  jy: number
  col: Rgb
  opacidad: number
}

export interface OpcionesAnillo {
  /** 0 … 1: aclara el gris del reposo (a 16 px se lee mejor). */
  contraste?: number
  /** Fondo claro (tema claro de Colmena): el token tal cual, más hondo que el pastel, y sin brillo. */
  claro?: boolean
  /** Avatares chicos: el brillo es un halo tenue en vez de shadowBlur, que es lo que más cuesta del cuadro. */
  barato?: boolean
}

const TAU = Math.PI * 2
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export function hash(i: number): number {
  let x = Math.imul(i ^ 0x27d4eb2d, 0x165667b1)
  x ^= x >>> 15
  x = Math.imul(x, 0x85ebca6b)
  x ^= x >>> 13
  return ((x >>> 0) / 4294967295) * 2 - 1
}

export function noise(x: number, seed: number): number {
  x += seed * 131.7
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * f * (f * (f * 6 - 15) + 10)
  const n0 = hash(i) * f
  const n1 = hash(i + 1) * (f - 1)
  return (n0 + (n1 - n0) * u) * 2
}

export function fbm(x: number, s: number): number {
  return noise(x, s) * 0.67 + noise(x * 2.13, s + 7) * 0.33
}

/** Semilla (u32) del id: FNV-1a. */
export function semillaDe(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry(seed: number): () => number {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function firmaDeSemilla(semilla: number): Firma {
  const r = mulberry(semilla >>> 0)
  return {
    lobulos: 2 + Math.floor(r() * 4),
    fase: r() * TAU,
    grosor: 0.05 + r() * 0.035,
    psi: (r() - 0.5) * 1.4,
    beta: 0.25 + r() * 0.35,
    abre: 0.35 + r() * 0.5,
    corte: [r() * TAU, r() * TAU],
    largoCorte: [0.5 + r() * 0.7, 0.4 + r() * 0.8],
    deforma: 0.02 + r() * 0.03,
    seed: Math.floor(r() * 9999),
  }
}

export function firmaDe(id: string): Firma {
  return firmaDeSemilla(semillaDe(id))
}

/** '#6ad6f2' → [106, 214, 242]. Lanza si no es un hex de 6 dígitos. */
export function rgbDeHex(hex: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`anillo: color inválido ${JSON.stringify(hex)}`)
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Objetivos de cada estado (el ser vivo los persigue con resortes). */
export const OBJETIVO: Record<EstadoAnillo, { c: number; w: number; abre: number; glow: number; lean: number; vel: number }> = {
  nada: { c: 0, w: 0, abre: 0, glow: 0, lean: 0, vel: 0.05 },
  trabajando: { c: 1, w: 0.07, abre: 1, glow: 0.55, lean: 0, vel: 1.3 },
  tetoca: { c: 1, w: 0.035, abre: 0.45, glow: 0.85, lean: 1, vel: 0.35 },
  termino: { c: 1, w: 0.03, abre: 0.4, glow: 0.45, lean: 0, vel: 0.5 },
}

/** Pose sin resortes para el estado (sin resortes): gira con el tiempo, con la velocidad que respira. */
export function poseFija(firma: Firma, estado: EstadoAnillo, col: Rgb, t: number): PoseAnillo {
  const o = OBJETIVO[estado]
  return {
    firma,
    t,
    c: o.c,
    glow: o.glow,
    w: o.w,
    abre: o.abre,
    lean: o.lean,
    pulso: 0,
    giro: 0.3 + t * o.vel + 0.4 * fbm(t * 0.3, firma.seed),
    jx: 0,
    jy: 0,
    col,
    opacidad: 1,
  }
}

/** Hacia dónde se aclara el color del estado en el tema oscuro (pastel): un blanco apenas verde, como la tinta. */
const PASTEL: Rgb = [226, 230, 227]
const PASTEL_MEZCLA = 0.3

/** Camino de una celda: hexágono con punta arriba (como las del logo) y las esquinas apenas redondeadas. */
export function caminoCelda(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const v: [number, number][] = []
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 6
    v.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  const medio = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as const
  ctx.beginPath()
  const ini = medio(v[5], v[0])
  ctx.moveTo(ini[0], ini[1])
  for (let i = 0; i < 6; i++) {
    const q = v[i]
    const m = medio(q, v[(i + 1) % 6])
    ctx.arcTo(q[0], q[1], m[0], m[1], r * 0.2)
  }
  ctx.closePath()
}

/** Color de la celda: del gris del reposo al pastel del estado (en claro, al token tal cual) según `c`. */
export function colorCelda(col: Rgb, c: number, opt: OpcionesAnillo = {}): Rgb {
  const k = clamp(opt.contraste ?? 0, 0, 1)
  const gris = opt.claro ? 186 - 26 * k : 98 + 24 * k
  const tono = opt.claro ? col : col.map((x, i) => lerp(x, PASTEL[i], PASTEL_MEZCLA))
  const cc = clamp(c, 0, 1)
  return [lerp(gris, tono[0], cc), lerp(gris + 4, tono[1], cc), lerp(gris + 1, tono[2], cc)]
}

/**
 * Celda llena del color de su estado (pastel en oscuro) con un brillo suave del mismo color; gris sólido y sin brillo
 * en reposo. Te toca late (`lean` y `pulso`); trabajando respira apenas (`abre` ≈ 1). Sin bordes ni neón.
 */
export function dibujarAnillo(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, a: PoseAnillo, opt: OpcionesAnillo = {}): void {
  if (!(a.opacidad > 0.003) || !(R > 0)) return
  const c = clamp(a.c, 0, 1)
  const claro = !!opt.claro
  // Solo trabajando abre del todo; te toca y terminó abren menos de la mitad.
  const respira = clamp((a.abre - 0.5) * 2, 0, 1) * c
  const latido = clamp(a.lean, 0, 1.2) * c
  const r =
    R *
    (1 +
      clamp(a.pulso, 0, 1) * 0.06 +
      0.03 * respira * Math.sin(a.t * TAU * 0.45) +
      0.07 * latido * (0.5 + 0.5 * Math.sin(a.t * TAU * 1.2)) ** 2)
  if (!(r > 0)) return
  const col = colorCelda(a.col, c, opt)
  const rgba = (al: number) => `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${+clamp(al, 0, 1).toFixed(3)})`
  const brillo = claro ? 0 : clamp(a.glow, 0, 1) * c
  const x0 = cx + a.jx * R
  const y0 = cy + a.jy * R

  ctx.save()
  ctx.globalAlpha *= clamp(a.opacidad, 0, 1)
  if (brillo > 0.02 && opt.barato) {
    caminoCelda(ctx, x0, y0, r * 1.22)
    ctx.fillStyle = rgba(0.18 * brillo)
    ctx.fill()
  } else if (brillo > 0.02) {
    ctx.shadowColor = rgba(0.6)
    ctx.shadowBlur = R * 0.55 * brillo
  }
  caminoCelda(ctx, x0, y0, r)
  ctx.fillStyle = rgba(1)
  ctx.fill()
  ctx.restore()
}
