// Un solo bucle para todos los avatares-anillo de Colmena (lista, cabecera del chat, tarjetas). En la lista puede
// haber muchas sesiones: un rAF compartido a lo sumo a 30 cuadros por segundo, un IntersectionObserver para todos,
// y solo se mueven los seres visibles que no están en reposo. Si no queda ninguno, el bucle duerme hasta que cambie
// un estado. Se corta con la pestaña oculta y queda quieto con soft/reduced-motion (`fijarQuieto`).
// Un mismo pane en dos lugares es el mismo ser: la fila y la cabecera del chat laten juntas.
import { COLORES_RESPALDO, dibujarAnillo, rgbDeHex, TOKEN_ESTADO, type EstadoAnillo, type Rgb } from './anillo'
import { crearAnillo, enReposoAnillo, fijarEstado, pasoAnillo, poseAnillo, quietoAnillo, type AnilloVivo } from './anilloVivo'

export interface DatosAvatar {
  /** pane_id: de ahí sale la firma. */
  id: string
  estado: EstadoAnillo
  urgente: boolean
  /** Lado del avatar en px CSS (16 lista, 20 cabecera, 28 tarjeta). */
  px: number
}

export interface RegistroAvatar {
  actualizar(estado: EstadoAnillo, urgente: boolean): void
  soltar(): void
}

interface Ser {
  anillo: AnilloVivo
  lienzos: Set<Lienzo>
}

interface Lienzo {
  cv: HTMLCanvasElement
  ctx: CanvasRenderingContext2D | null
  ser: Ser
  id: string
  lado: number
  R: number
  contraste: number
  /** Hasta 20 px: 15 cuadros por segundo y brillo barato (halo en vez de shadowBlur). */
  chico: boolean
  visible: boolean
}

/** El lienzo sangra por fuera del avatar (margen negativo) para que el brillo no se corte. */
export function sangriaDe(px: number): number {
  return px > 20 ? 4 : 3
}

const CUADRO_MIN_MS = 1000 / 30 - 4

let cuadro = 0
const seres = new Map<string, Ser>()
const lienzos = new Map<HTMLCanvasElement, Lienzo>()
let raf = 0
let ultimo = 0
let quieto = false
let claro = false
let colores: Record<EstadoAnillo, Rgb> = COLORES_RESPALDO
let io: IntersectionObserver | null = null
let temaObs: MutationObserver | null = null

function temaClaro(): boolean {
  // El notch es negro en los dos temas.
  const raiz = document.documentElement
  return raiz.getAttribute('data-theme') === 'light' && !raiz.classList.contains('notch')
}

/** Los colores salen de los tokens del tema activo; si falta uno, se avisa y queda el de respaldo. */
function leerColores(): Record<EstadoAnillo, Rgb> {
  const estilo = getComputedStyle(document.documentElement)
  const out = { ...COLORES_RESPALDO }
  for (const [estado, token] of Object.entries(TOKEN_ESTADO) as [EstadoAnillo, string][]) {
    const v = estilo.getPropertyValue(token)
    if (!v.trim()) continue
    try {
      out[estado] = rgbDeHex(v)
    } catch (e) {
      console.warn(`[anillos] el token ${token} no es un color; uso el de respaldo`, e)
    }
  }
  return out
}

function pintar(l: Lienzo) {
  const c = l.ctx
  if (!c) return
  c.clearRect(0, 0, l.lado, l.lado)
  dibujarAnillo(c, l.lado / 2, l.lado / 2, l.R, poseAnillo(l.ser.anillo), { contraste: l.contraste, claro, barato: l.chico })
}

/** Los chicos (hasta 20 px) se pintan un cuadro sí y uno no: 15 por segundo alcanzan a ese tamaño. */
function pintarSer(s: Ser, cuadro = 0) {
  for (const l of s.lienzos) if (l.visible && (!l.chico || cuadro % 2 === 0)) pintar(l)
}

const serVisible = (s: Ser) => [...s.lienzos].some((l) => l.visible)

function cortar() {
  if (raf) cancelAnimationFrame(raf)
  raf = 0
}

function puedeCorrer() {
  return !quieto && !document.hidden && lienzos.size > 0
}

function hayQueMover() {
  for (const s of seres.values()) if (serVisible(s) && !enReposoAnillo(s.anillo)) return true
  return false
}

function tick(ahora: number) {
  raf = 0
  const dtMs = ahora - ultimo
  if (dtMs >= 0 && dtMs < CUADRO_MIN_MS) {
    if (puedeCorrer()) raf = requestAnimationFrame(tick)
    return
  }
  ultimo = ahora
  cuadro++
  let activos = 0
  for (const s of seres.values()) {
    if (!serVisible(s) || enReposoAnillo(s.anillo)) continue
    pasoAnillo(s.anillo, dtMs / 1000)
    pintarSer(s, cuadro)
    activos++
  }
  if (activos && puedeCorrer()) raf = requestAnimationFrame(tick)
}

function despertar() {
  if (raf || !puedeCorrer() || !hayQueMover()) return
  ultimo = performance.now()
  raf = requestAnimationFrame(tick)
}

function alVisibilidad() {
  if (document.hidden) cortar()
  else despertar()
}

function alTema() {
  claro = temaClaro()
  colores = leerColores()
  for (const s of seres.values()) {
    s.anillo.colores = colores
    if (quieto) quietoAnillo(s.anillo)
    for (const l of s.lienzos) pintar(l)
  }
  despertar()
}

function armar() {
  claro = temaClaro()
  colores = leerColores()
  document.addEventListener('visibilitychange', alVisibilidad)
  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver((ents) => {
      let aparece = false
      for (const en of ents) {
        const l = lienzos.get(en.target as HTMLCanvasElement)
        if (!l) continue
        if (en.isIntersecting && !l.visible) {
          l.visible = true
          pintar(l)
          aparece = true
        } else if (!en.isIntersecting) l.visible = false
      }
      if (aparece) despertar()
    })
  }
  if (typeof MutationObserver === 'function') {
    temaObs = new MutationObserver(alTema)
    temaObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  }
}

function desarmar() {
  cortar()
  document.removeEventListener('visibilitychange', alVisibilidad)
  io?.disconnect()
  io = null
  temaObs?.disconnect()
  temaObs = null
}

export function registrarAnillo(cv: HTMLCanvasElement, d: DatosAvatar): RegistroAvatar {
  if (!lienzos.size) armar()
  let ser = seres.get(d.id)
  if (!ser) {
    ser = { anillo: crearAnillo(d.id, d.estado, { colores, urgente: d.urgente, montaje: true }), lienzos: new Set() }
    seres.set(d.id, ser)
  } else {
    // El mismo ser en otro lugar (otra vista): manda el estado del registro nuevo.
    fijarEstado(ser.anillo, d.estado, d.urgente)
  }
  const extra = sangriaDe(d.px)
  const lado = d.px + 2 * extra
  const dpr = Math.min(3, window.devicePixelRatio || 1)
  cv.width = Math.round(lado * dpr)
  cv.height = Math.round(lado * dpr)
  cv.style.width = cv.style.height = `${lado}px`
  cv.style.margin = `-${extra}px`
  const ctx = cv.getContext('2d')
  if (!ctx) console.warn('[anillos] el canvas no dio un contexto 2D; el avatar no se dibuja')
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
  const l: Lienzo = {
    cv,
    ctx,
    ser,
    id: d.id,
    lado,
    R: d.px * 0.44,
    chico: d.px <= 20,
    contraste: d.px <= 16 ? 1 : 0,
    // Sin IntersectionObserver (jsdom viejo, WebView raro) se da por visible.
    visible: !io,
  }
  ser.lienzos.add(l)
  lienzos.set(cv, l)
  io?.observe(cv)
  if (quieto) quietoAnillo(ser.anillo)
  pintar(l)
  const s = ser
  return {
    actualizar(estado, urgente) {
      fijarEstado(s.anillo, estado, urgente)
      if (quieto) {
        quietoAnillo(s.anillo)
        for (const x of s.lienzos) pintar(x)
        return
      }
      despertar()
    },
    soltar() {
      io?.unobserve(cv)
      lienzos.delete(cv)
      s.lienzos.delete(l)
      if (!s.lienzos.size && seres.get(l.id) === s) seres.delete(l.id)
      if (!lienzos.size) desarmar()
    },
  }
}

/** Soft o reduced-motion: cada avatar queda en un cuadro quieto de su estado. */
export function fijarQuieto(v: boolean): void {
  if (v === quieto) return
  quieto = v
  if (v) {
    cortar()
    for (const s of seres.values()) {
      quietoAnillo(s.anillo)
      for (const l of s.lienzos) pintar(l)
    }
  } else despertar()
}

/** Para tests y diagnóstico. */
export function estadoBucle(): { seres: number; lienzos: number; corriendo: boolean } {
  return { seres: seres.size, lienzos: lienzos.size, corriendo: raf !== 0 }
}
