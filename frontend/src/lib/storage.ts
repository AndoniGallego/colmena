import type { Drafts } from './drafts'
import { DEFAULT_LOGO, isLogoVariant, type LogoVariant } from './colmena'

/**
 * Registro único de las claves de localStorage. Agregar una clave nueva es agregar una fila acá;
 * el test de arquitectura impide tocar localStorage desde cualquier otro archivo.
 * Los nombres de clave no se cambian: son las preferencias que ya tienen guardadas los usuarios.
 */
export const CLAVES = {
  tema: 'orq.theme',
  movimiento: 'orq.motion',
  borradores: 'orq.borradores',
  biblioteca: 'orq.biblioteca',
  limpiezaDias: 'orq.limpieza.dias',
  buscadorRecientes: 'orq.buscador.recientes',
  logo: 'orq.logo',
  notasCola: 'colmena.notas.cola',
  preguntas: 'orq.preguntas',
  horasProyecto: 'orq.horas.proyecto',
  terminalesHistorial: 'orq.terminales.historial',
  pushPrefs: 'orq.push.prefs',
  comentariosDiff: 'orq.comentariosDiff',
  nuevaModo: 'orq.nuevaModo',
  nuevaRepo: 'orq.nuevaRepo',
  ajustesPestana: 'colmena.ajustes.pestana',
  terminalVivoLetra: 'colmena.vivo.letra',
  terminalWrap: 'orq.terminal.wrap',
  anchoTablero: 'orq.anchoTablero',
  idioma: 'colmena.idioma',
} as const

/** Texto crudo guardado, o null si no hay nada o el almacenamiento no anda. */
export function leerTexto(clave: string): string | null {
  try {
    return localStorage.getItem(clave)
  } catch {
    return null
  }
}

/** Devuelve false si no se pudo guardar (almacenamiento bloqueado o lleno): el estado queda solo en memoria. */
export function guardarTexto(clave: string, valor: string): boolean {
  try {
    localStorage.setItem(clave, valor)
    return true
  } catch {
    return false
  }
}

export function borrarClave(clave: string): void {
  try {
    localStorage.removeItem(clave)
  } catch {
    /* nada que borrar */
  }
}

/** JSON guardado, o undefined si falta, está roto o el almacenamiento no anda. */
export function leerJson(clave: string): unknown {
  const raw = leerTexto(clave)
  if (raw === null) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

export const guardarJson = (clave: string, valor: unknown): boolean => guardarTexto(clave, JSON.stringify(valor))

function read<T>(key: string, fallback: T): T {
  const raw = leerTexto(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

const write = guardarJson

export type Theme = 'dark' | 'light'
export const loadTheme = (): Theme => (read<string>(CLAVES.tema, 'dark') === 'light' ? 'light' : 'dark')
export const saveTheme = (t: Theme) => write(CLAVES.tema, t)

export type MotionPref = 'full' | 'soft'
export const loadMotion = (): MotionPref => (read<string>(CLAVES.movimiento, 'full') === 'soft' ? 'soft' : 'full')
export const saveMotion = (m: MotionPref) => write(CLAVES.movimiento, m)

export const loadDrafts = () => read<Drafts>(CLAVES.borradores, {})
export const saveDrafts = (d: Drafts) => write(CLAVES.borradores, d)

export interface BibPrefs {
  layout: 'grid' | 'list'
  /** Ancho del visor como porcentaje del área, entre 40 y 65. */
  panel: number
  /** Última visita: lo posterior cuenta como nuevo. */
  visit: string
}
export const loadBibPrefs = (): BibPrefs => {
  const raw = read<Partial<BibPrefs>>(CLAVES.biblioteca, {})
  const panel = Number(raw.panel)
  return {
    layout: raw.layout === 'list' ? 'list' : 'grid',
    panel: Number.isFinite(panel) ? Math.min(65, Math.max(40, panel)) : 52,
    visit: typeof raw.visit === 'string' ? raw.visit : '',
  }
}
export const saveBibPrefs = (p: BibPrefs) => write(CLAVES.biblioteca, p)

export const loadLimpiezaDias = (): number | null => {
  const n = read<number | null>(CLAVES.limpiezaDias, null)
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 30 ? n : null
}
export const saveLimpiezaDias = (n: number) => write(CLAVES.limpiezaDias, n)

export const loadRecientes = (): string[] => {
  const raw = read<unknown>(CLAVES.buscadorRecientes, [])
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string').slice(0, 6) : []
}
export const saveRecientes = (ids: string[]) => write(CLAVES.buscadorRecientes, ids)

export const loadLogo = (): LogoVariant => {
  const v = read<unknown>(CLAVES.logo, DEFAULT_LOGO)
  return isLogoVariant(v) ? v : DEFAULT_LOGO
}
export const saveLogo = (v: LogoVariant) => write(CLAVES.logo, v)
