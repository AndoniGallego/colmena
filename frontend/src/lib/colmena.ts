// Geometría y marca de Colmena. Sin dependencias: lo usan los componentes y tools/iconos.mjs.

export interface Pt {
  x: number
  y: number
}
export interface Cell extends Pt {
  d: string
}

const f = (n: number) => +n.toFixed(2)
const SQ3 = Math.sqrt(3)

/** Vértices de un hexágono con punta arriba. */
export function hexPoints(cx: number, cy: number, r: number): Pt[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((-90 + 60 * i) * Math.PI) / 180
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }
  })
}

/** Hexágono con punta arriba y esquinas redondeadas (`round` = distancia del corte en cada vértice). */
export function hexPath(cx: number, cy: number, r: number, round = r * 0.2): string {
  const v = hexPoints(cx, cy, r)
  const k = Math.min(0.5, round / r)
  const lerp = (a: Pt, b: Pt, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  let d = ''
  v.forEach((p, i) => {
    const prev = v[(i + 5) % 6]
    const next = v[(i + 1) % 6]
    const a = lerp(p, prev, k)
    const b = lerp(p, next, k)
    d += `${i ? 'L' : 'M'}${f(a.x)} ${f(a.y)}Q${f(p.x)} ${f(p.y)} ${f(b.x)} ${f(b.y)}`
  })
  return `${d}Z`
}

/** Centro de una celda en coordenadas axiales de una grilla de hexágonos con punta arriba. */
export function axial(q: number, r: number, step: number, c = 32): Pt {
  return { x: c + step * (q + r / 2), y: c + step * (SQ3 / 2) * r }
}

const cell = (p: Pt, r: number, round?: number): Cell => ({ ...p, d: hexPath(p.x, p.y, r, round) })

// ---------- Panal: centro + anillo de 6 ----------
export interface PanalGeo {
  center: Cell
  /** En sentido horario desde arriba a la derecha: el orden en que se encienden. */
  ring: Cell[]
  r: number
}
export function panalGeo(gap = 2.6, r = 10.2): PanalGeo {
  const step = SQ3 * r + gap
  const order: [number, number][] = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]]
  return { center: cell(axial(0, 0, step), r), ring: order.map(([q, s]) => cell(axial(q, s, step), r)), r }
}

// ---------- Íconos estáticos (PWA, favicon) ----------
export interface IconPalette {
  bg: [string, string, string]
  ink: string
  lit: string
  dim: string
  glow: string
}
/** Mismo valor que --accent-fill en base.css (un test lo ata); el ícono se genera en Node, sin CSS. */
const ACCENT_FILL = '#c6f25e'
export const ICON_PALETTE: IconPalette = {
  bg: ['#1b211d', '#101412', '#090b0a'],
  ink: '#e9e7df',
  lit: ACCENT_FILL,
  dim: 'rgba(233,231,223,0.16)',
  glow: ACCENT_FILL,
}

export interface IconOpts {
  /** Tamaño de salida en px, sólo para ajustar trazos finos en tamaños chicos. */
  px?: number
  /** Radio de las esquinas del fondo sobre 512 (0 = sangrado completo, para maskable/apple). */
  radius?: number
  /** Escala del logo dentro del cuadro (maskable usa zona segura). */
  scale?: number
  palette?: IconPalette
}

/** Celdas encendidas en el ícono: tres vecinas arriba a la derecha y una suelta abajo. */
const ICON_LIT = [0, 1, 3]

function markSvg(px: number, p: IconPalette): string {
  const small = px <= 48
  const g = panalGeo(small ? 4.4 : 2.6, small ? 10.6 : 10.2)
  const ring = g.ring.map((c, i) => `<path d="${c.d}" fill="${ICON_LIT.includes(i) ? p.lit : p.dim}"/>`).join('')
  return `<path d="${g.center.d}" fill="${p.ink}"/>${ring}`
}

/** SVG completo de un ícono de app 512×512 con el panal. */
export function iconSvg(o: IconOpts = {}): string {
  const p = o.palette ?? ICON_PALETTE
  const px = o.px ?? 512
  const radius = o.radius ?? 114
  const scale = o.scale ?? (px <= 48 ? 7.4 : 6.6)
  const off = f(256 - 32 * scale)
  const glowAt = { x: 340, y: 190 }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${px}" height="${px}"><defs>` +
    `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset=".55" stop-color="${p.bg[1]}"/><stop offset="1" stop-color="${p.bg[2]}"/></linearGradient>` +
    `<radialGradient id="gl" gradientUnits="userSpaceOnUse" cx="${glowAt.x}" cy="${glowAt.y}" r="230"><stop offset="0" stop-color="${p.glow}" stop-opacity="0.24"/><stop offset=".5" stop-color="${p.glow}" stop-opacity="0.06"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="vg" cx=".5" cy="0" r="1"><stop offset="0" stop-color="#fff" stop-opacity="0.06"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="cl"><rect width="512" height="512" rx="${radius}"/></clipPath></defs>` +
    `<g clip-path="url(#cl)"><rect width="512" height="512" fill="url(#bg)"/><rect width="512" height="512" fill="url(#vg)"/>` +
    (px > 48 ? `<rect width="512" height="512" fill="url(#gl)"/>` : '') +
    `<g transform="translate(${off} ${off}) scale(${scale})">${markSvg(px, p)}</g>` +
    (radius && px > 48 ? `<rect x="1.5" y="1.5" width="509" height="509" rx="${radius - 1.5}" fill="none" stroke="#fff" stroke-opacity="0.08" stroke-width="3"/>` : '') +
    `</g></svg>`
  )
}
