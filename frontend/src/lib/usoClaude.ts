import { localeIntl, t } from '../i18n'
import { fmtTokens } from './formato'

export interface DiosTokens {
  input: number
  cache_write: number
  cache_read: number
  output: number
  mensajes: number
  total: number
}

export interface DiosDia extends DiosTokens {
  fecha: string
}

export type UsoRango = 'hoy' | '7d' | '30d'
export type UsoAgrupar = 'sesiones' | 'proyectos' | 'modelos'
export type FilaTipo = '' | 'otras'

/** Costo equivalente en la API: null si ningún modelo del grupo tiene precio; parcial si falta el de alguno. */
export interface UsoCosto {
  usd: number | null
  usdParcial: boolean
}

export type UsoTotal = DiosTokens & UsoCosto
export type UsoDia = DiosDia & UsoCosto

export interface UsoHoy {
  total: number
  usd: number | null
}

export interface UsoFila extends DiosTokens, UsoCosto {
  id: string
  nombre: string
  detalle: string
  tipo: FilaTipo
}

export interface UsoLimite {
  pct: number
  resetsAt: string | null
  vencido: boolean
}

export interface UsoLimites {
  fiveHour: UsoLimite | null
  sevenDay: UsoLimite | null
  actualizado: string | null
}

export interface ClaudeUso {
  generado: string
  totales: Record<UsoRango, UsoTotal>
  historial: UsoDia[]
  desglose: Record<UsoRango, Record<UsoAgrupar, UsoFila[]>>
  limites: UsoLimites | null
}

export const RANGOS: UsoRango[] = ['hoy', '7d', '30d']
export const AGRUPAR: UsoAgrupar[] = ['sesiones', 'proyectos', 'modelos']
const RANGO_CLAVE: Record<UsoRango, string> = { hoy: 'hoy', '7d': 'd7', '30d': 'd30' }
export const rangoLabel = (r: UsoRango): string => t(`secciones.uso.rango.${RANGO_CLAVE[r]}`)
export const rangoSufijo = (r: UsoRango): string => t(`secciones.uso.rangoSufijo.${RANGO_CLAVE[r]}`)
export const agruparLabel = (a: UsoAgrupar): string => t(`secciones.uso.agrupar.${a}`)

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
const s = (v: unknown) => (typeof v === 'string' ? v : '')

function tokens(raw: any): DiosTokens {
  return { input: n(raw?.input), cache_write: n(raw?.cache_write), cache_read: n(raw?.cache_read), output: n(raw?.output), mensajes: n(raw?.mensajes), total: n(raw?.total) }
}

const usdOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

function costo(raw: any): UsoCosto {
  return { usd: usdOf(raw?.usd), usdParcial: raw?.usd_parcial === true }
}

function fila(raw: any): UsoFila | null {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null
  const tipo: FilaTipo = raw.tipo ? 'otras' : ''
  return { id: raw.id, nombre: s(raw.nombre) || raw.id, detalle: s(raw.detalle), tipo, ...tokens(raw), ...costo(raw) }
}

function limite(raw: any): UsoLimite | null {
  if (!raw || typeof raw.pct !== 'number' || !Number.isFinite(raw.pct)) return null
  const resetsAt = typeof raw.resets_at === 'string' && !Number.isNaN(Date.parse(raw.resets_at)) ? raw.resets_at : null
  return { pct: Math.max(0, Math.min(100, raw.pct)), resetsAt, vencido: raw.vencido === true }
}

export function normalizeClaudeUso(raw: any): ClaudeUso {
  const totales = {} as Record<UsoRango, UsoTotal>
  const desglose = {} as Record<UsoRango, Record<UsoAgrupar, UsoFila[]>>
  for (const r of RANGOS) {
    totales[r] = { ...tokens(raw?.totales?.[r]), ...costo(raw?.totales?.[r]) }
    desglose[r] = {} as Record<UsoAgrupar, UsoFila[]>
    for (const a of AGRUPAR) {
      const list = raw?.desglose?.[r]?.[a]
      desglose[r][a] = (Array.isArray(list) ? list : []).map(fila).filter((f: UsoFila | null): f is UsoFila => f !== null)
    }
  }
  const historial = (Array.isArray(raw?.historial) ? raw.historial : [])
    .filter((d: any) => typeof d?.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha))
    .map((d: any) => ({ fecha: d.fecha as string, ...tokens(d), ...costo(d) }))
  const l = raw?.limites
  const fiveHour = limite(l?.five_hour)
  const sevenDay = limite(l?.seven_day)
  const limites = fiveHour || sevenDay ? { fiveHour, sevenDay, actualizado: s(l?.actualizado) || null } : null
  return { generado: s(raw?.generado), totales, historial, desglose, limites }
}

const PALETA = ['var(--st-working)', '#a78bfa', 'var(--st-blocked)', 'var(--st-done)', '#f472b6', '#22d3ee', '#a3e635', '#fb923c']

export interface DesgloseItem {
  key: string
  label: string
  sub: string
  n: number
  pct: number
  color: string
  tipo: FilaTipo
  tokens: DiosTokens
  usd?: number | null
  usdParcial?: boolean
}

/** Filas del desglose listas para la barra: porcentaje sobre el total y un color estable por posición. */
export function itemsDesglose(filas: UsoFila[]): DesgloseItem[] {
  const total = filas.reduce((acc, f) => acc + f.total, 0)
  let i = 0
  return filas.map((f) => {
    const color = f.tipo === 'otras' ? 'var(--text-4)' : PALETA[i++ % PALETA.length]
    const { id, nombre, detalle, tipo, usd, usdParcial, ...tk } = f
    return { key: id, label: nombre, sub: detalle, n: f.total, pct: total ? (f.total * 100) / total : 0, color, tipo, tokens: tk, usd, usdParcial }
  })
}

export function pctLabel(pct: number, n: number): string {
  return pct < 1 && n > 0 ? '<1' : String(Math.round(pct))
}

const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']

/** «se reinicia en 2 h 10 min» o «se reinicia el lun 3 a las 14:00». */
export function reinicioLabel(lim: UsoLimite, now: Date = new Date()): string {
  if (lim.vencido) return t('secciones.uso.reinicio.ya')
  if (!lim.resetsAt) return t('secciones.uso.reinicio.sinHora')
  const at = new Date(lim.resetsAt)
  const min = Math.round((at.getTime() - now.getTime()) / 60_000)
  if (min <= 0) return t('secciones.uso.reinicio.ya')
  if (min < 60) return t('secciones.uso.reinicio.min', { min })
  if (min < 24 * 60) {
    const h = Math.floor(min / 60)
    const m = min % 60
    return m ? t('secciones.uso.reinicio.horasMin', { h, m }) : t('secciones.uso.reinicio.horas', { h })
  }
  const hh = String(at.getHours()).padStart(2, '0')
  const mm = String(at.getMinutes()).padStart(2, '0')
  return t('secciones.uso.reinicio.fecha', { dia: t(`secciones.dia.${DIAS[at.getDay()]}`), n: at.getDate(), hora: `${hh}:${mm}` })
}

export type LimiteEstado = 'ok' | 'aviso' | 'tope'
export const limiteEstado = (pct: number): LimiteEstado => (pct >= 95 ? 'tope' : pct >= 75 ? 'aviso' : 'ok')

/** Una línea con el detalle por tipo de token, para el hover y la vista expandida. */
export function detalleTokens(tk: DiosTokens): string {
  const cache = tk.cache_read + tk.cache_write
  return t('secciones.uso.detalleTokens', { entrada: fmtTokens(tk.input), cache: fmtTokens(cache), salida: fmtTokens(tk.output), mensajes: t('secciones.uso.mensajes', { n: tk.mensajes }, tk.mensajes) })
}

/** Dólares equivalentes en la API; «—» si el modelo no tiene precio (nunca $0). */
export function fmtUsd(usd: number | null | undefined): string {
  return usd === null || usd === undefined ? '—' : new Intl.NumberFormat(localeIntl(), { style: 'currency', currency: 'USD' }).format(usd)
}

/** «312 k tok · ≈ US$ 4,10 hoy» para la tarjeta de la sesión; vacío si hoy no usó nada. */
export function usoHoyLine(uso: UsoHoy | null | undefined): string {
  if (!uso || uso.total <= 0) return ''
  return t('compartido.uso.hoy', { tokens: fmtTokens(uso.total), usd: fmtUsd(uso.usd) })
}
